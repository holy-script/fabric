import { listCronJobs } from "../db/crons.js";
import { readMemoryRecords } from "../db/memory.js";
import { listSongs, listPlaylists, getRecentPlayback } from "../music/store.js";
import { defaultStudyDeckRegistry } from "../modules/study-decks/registry.js";

export const UPSTREAM_TIMEOUT_MS = 2500;

export interface CockpitApiOptions {
  cloudBaseUrl?: string;
  apiSecret?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface CockpitSnapshot {
  generatedAt: string;
  cloud: {
    configured: boolean;
    reachable: boolean;
    health: Record<string, unknown> | null;
    quotas: Record<string, unknown> | null;
    quests: Record<string, unknown> | null;
    approvals: Record<string, unknown> | null;
    skills: Record<string, unknown> | null;
    graphNodes: Array<Record<string, unknown>>;
    errors: string[];
  };
  gateway: {
    crons: Array<{
      id: string;
      key: string;
      title: string;
      scheduleType: string;
      jobType: string;
      enabled: boolean;
      nextRunAt?: string | null;
      lastRunAt?: string | null;
    }>;
    memory: Array<{
      domain: string;
      key: string;
      title: string;
      type: string;
      updatedAt?: string;
    }>;
    studyDecks: Array<{
      id: string;
      title: string;
      bankKey: string;
    }>;
    sonicMind: {
      songsCount: number;
      playlistsCount: number;
      recentTracks: Array<{ videoId: string; title: string; artist?: string; accessDate?: number }>;
      topPlaylists: Array<{ id: string; name: string; count: number; isSmartMix: boolean }>;
      ambientMood: string | null;
      lastSyncedAt: string | null;
    };
  };
}

function resolveCloudConfig(options: CockpitApiOptions = {}): {
  baseUrl: string;
  apiSecret: string;
} {
  const baseUrl = (
    options.cloudBaseUrl ??
    process.env.FABRIC_CLOUD_BRAIN_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const apiSecret = (
    options.apiSecret ??
    process.env.FABRIC_API_SECRET ??
    ""
  ).trim();
  return { baseUrl, apiSecret };
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchCloudJson<T = Record<string, unknown>>(
  baseUrl: string,
  apiSecret: string,
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: Record<string, unknown>;
    timeoutMs?: number;
    fetcher?: typeof fetch;
  } = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {};
    if (apiSecret) {
      headers["Authorization"] = `Bearer ${apiSecret}`;
    }
    if (options.body) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await fetcher(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await resp.text();
    let parsed: T | null = null;
    try {
      parsed = text ? (JSON.parse(text) as T) : null;
    } catch {
      parsed = null;
    }
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        data: parsed,
        error: `HTTP ${resp.status}`,
      };
    }
    return { ok: true, status: resp.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function aggregateCockpitSnapshot(
  options: CockpitApiOptions = {}
): Promise<CockpitSnapshot> {
  const { baseUrl, apiSecret } = resolveCloudConfig(options);
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const fetcher = options.fetcher ?? globalThis.fetch;
  const errors: string[] = [];

  const cloudConfigured = Boolean(baseUrl);

  const emptyRes: { ok: boolean; status: number; data: Record<string, unknown> | null; error?: string } = {
    ok: false,
    status: 0,
    data: null,
  };

  const [
    healthRes,
    quotasRes,
    questsRes,
    approvalsRes,
    skillsRes,
    graphRes,
    crons,
    memory,
    songs,
    playlists,
    recentPlayback,
  ] = await Promise.all([
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/health", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/quotas", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/quests", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/approvals", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/skills", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    cloudConfigured
      ? fetchCloudJson(baseUrl, apiSecret, "/graph/lens?limit=40", { timeoutMs, fetcher })
      : Promise.resolve(emptyRes),
    withTimeout(listCronJobs({ limit: 15 }), timeoutMs, []),
    withTimeout(readMemoryRecords({ limit: 12 }), timeoutMs, []),
    withTimeout(listSongs(), timeoutMs, []),
    withTimeout(listPlaylists(), timeoutMs, []),
    withTimeout(getRecentPlayback(5), timeoutMs, []),
  ]);

  if (cloudConfigured) {
    if (!healthRes.ok) errors.push(`health: ${healthRes.error ?? "failed"}`);
    if (!quotasRes.ok) errors.push(`quotas: ${quotasRes.error ?? "failed"}`);
    if (!questsRes.ok) errors.push(`quests: ${questsRes.error ?? "failed"}`);
    if (!approvalsRes.ok) errors.push(`approvals: ${approvalsRes.error ?? "failed"}`);
    if (!skillsRes.ok) errors.push(`skills: ${skillsRes.error ?? "failed"}`);
  }

  const graphNodesRaw = (graphRes.data as { nodes?: Array<Record<string, unknown>> } | null)?.nodes;
  const graphNodes = Array.isArray(graphNodesRaw) ? graphNodesRaw : [];

  const studyDecks = (() => {
    try {
      return defaultStudyDeckRegistry.listDecks().map((d) => ({
        id: d.id,
        title: d.title,
        bankKey: d.bankKey,
      }));
    } catch {
      return [];
    }
  })();

  return {
    generatedAt: new Date().toISOString(),
    cloud: {
      configured: cloudConfigured,
      reachable: Boolean(healthRes.ok),
      health: healthRes.ok ? healthRes.data : null,
      quotas: quotasRes.ok ? quotasRes.data : null,
      quests: questsRes.ok ? questsRes.data : null,
      approvals: approvalsRes.ok ? approvalsRes.data : null,
      skills: skillsRes.ok ? skillsRes.data : null,
      graphNodes,
      errors,
    },
    gateway: {
      crons: (Array.isArray(crons) ? crons : []).map((c: any) => ({
        id: String(c.id ?? c.key ?? ""),
        key: String(c.key ?? ""),
        title: String(c.title ?? c.key ?? "Cron"),
        scheduleType: String(c.scheduleType ?? "cron"),
        jobType: String(c.jobType ?? "reminder"),
        enabled: Boolean(c.enabled),
        nextRunAt: c.nextRunAt ? String(c.nextRunAt) : null,
        lastRunAt: c.lastRunAt ? String(c.lastRunAt) : null,
      })),
      memory: (Array.isArray(memory) ? memory : []).map((m: any) => ({
        domain: String(m.domain ?? "core"),
        key: String(m.key ?? ""),
        title: String(m.title ?? m.key ?? "Memory"),
        type: String(m.type ?? "fact"),
        updatedAt: m.updatedAt ? String(m.updatedAt) : undefined,
      })),
      studyDecks,
      sonicMind: (() => {
        const songList = Array.isArray(songs) ? songs : [];
        const playlistList = Array.isArray(playlists) ? playlists : [];
        const recentList = Array.isArray(recentPlayback) ? recentPlayback : [];
        const moodCounts = new Map<string, number>();
        for (const s of songList) {
          for (const m of s.context?.sonicTexture?.mood || []) {
            const key = String(m).trim().toLowerCase();
            if (key) moodCounts.set(key, (moodCounts.get(key) || 0) + 1);
          }
        }
        let ambientMood: string | null = null;
        let topCount = 0;
        for (const [m, c] of moodCounts.entries()) {
          if (c > topCount) {
            ambientMood = m;
            topCount = c;
          }
        }
        const recentTracks = recentList.length > 0
          ? recentList.slice(0, 5).map((r: any) => ({
              videoId: String(r.videoId),
              title: String(r.title || r.videoId),
              artist: r.uploader ? String(r.uploader) : undefined,
              accessDate: typeof r.accessDate === "number" ? r.accessDate : undefined,
            }))
          : songList.slice(0, 5).map((s) => ({
              videoId: s.id,
              title: s.title,
              artist: s.artist,
              accessDate: s.telemetry?.lastPlayedAt,
            }));
        const topPlaylists = playlistList.slice(0, 4).map((p) => ({
          id: p.id,
          name: p.name,
          count: Array.isArray(p.songIds) ? p.songIds.length : 0,
          isSmartMix: Boolean(p.isSmartMix),
        }));
        const lastTs = recentList[0]?.accessDate ?? songList[0]?.telemetry?.updatedAt ?? null;
        return {
          songsCount: songList.length,
          playlistsCount: playlistList.length,
          recentTracks,
          topPlaylists,
          ambientMood,
          lastSyncedAt: lastTs ? new Date(lastTs).toISOString() : null,
        };
      })(),
    },
  };
}

export function isAuthorizedCockpitMutation(
  authHeader: string | string[] | undefined,
  secretHeader: string | string[] | undefined,
  expectedSecret?: string
): boolean {
  const secret = (expectedSecret ?? process.env.FABRIC_API_SECRET ?? "").trim();
  if (!secret) return false;

  const authVal = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (authVal && authVal.startsWith("Bearer ")) {
    const token = authVal.slice("Bearer ".length).trim();
    if (token === secret) return true;
  }

  const hdrVal = Array.isArray(secretHeader) ? secretHeader[0] : secretHeader;
  if (hdrVal && hdrVal.trim() === secret) return true;

  return false;
}

export async function executeCockpitAction(
  action: string,
  payload: Record<string, unknown>,
  options: CockpitApiOptions = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { baseUrl, apiSecret } = resolveCloudConfig(options);
  if (!baseUrl) {
    return {
      status: 503,
      body: { ok: false, error: "FABRIC_CLOUD_BRAIN_URL is not configured" },
    };
  }

  const timeoutMs = Math.max(options.timeoutMs ?? UPSTREAM_TIMEOUT_MS, 8000);
  const fetcher = options.fetcher ?? globalThis.fetch;

  switch (action) {
    case "approve":
    case "reject": {
      const id = String(payload.id ?? "").trim();
      if (!id) return { status: 400, body: { ok: false, error: "Missing approval 'id'" } };
      const res = await fetchCloudJson(baseUrl, apiSecret, "/approvals/decide", {
        method: "POST",
        body: {
          id,
          decision: action,
          reason: typeof payload.reason === "string" ? payload.reason : undefined,
          decidedBy: "cockpit",
        },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_create": {
      const res = await fetchCloudJson(baseUrl, apiSecret, "/quests", {
        method: "POST",
        body: payload,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 201 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_status": {
      const res = await fetchCloudJson(baseUrl, apiSecret, "/quests", {
        method: "POST",
        body: {
          slug: payload.slug,
          status: payload.status,
        },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_run": {
      const dryRun = payload.dryRun === true;
      const res = await fetchCloudJson(
        baseUrl,
        apiSecret,
        `/quests/run${dryRun ? "?dryRun=true" : ""}`,
        {
          method: "POST",
          body: {
            questId: payload.questId,
            dryRun,
            force: payload.force !== false,
          },
          timeoutMs,
          fetcher,
        }
      );
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_artifact": {
      const slug = String(payload.slug ?? "").trim();
      if (!slug) return { status: 400, body: { ok: false, error: "Missing quest 'slug'" } };
      const res = await fetchCloudJson(
        baseUrl,
        apiSecret,
        `/quests/artifact?slug=${encodeURIComponent(slug)}`,
        { method: "GET", timeoutMs, fetcher }
      );
      return {
        status: res.ok ? 200 : res.status || 404,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "ooda_dry_run": {
      const res = await fetchCloudJson(baseUrl, apiSecret, "/ooda/tick?dryRun=true", {
        method: "POST",
        body: { dryRun: true },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    default:
      return { status: 400, body: { ok: false, error: `Unknown action: ${action}` } };
  }
}
