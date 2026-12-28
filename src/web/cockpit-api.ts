import fs from "fs";
import path from "path";
import {
  listCronJobs,
  createCronJob,
  updateCronJob,
  deleteCronJob,
  snoozeCronJob,
  getCronJob,
} from "../db/crons.js";
import { triggerCronJobNow } from "../services/crons/scheduler.js";
import {
  readMemoryRecords,
  writeMemoryRecord,
  deleteMemoryRecord,
} from "../db/memory.js";
import {
  db,
  getUserState,
  getRecentTrades,
  getActiveSession,
  createTrade,
  startSession,
  clearSession,
  createKnowledgeItem,
  hasKnowledgeItemBySourceUrl,
} from "../db/firestore.js";
import {
  isNotionConfigured,
  queryNotionKnowledgeDatabase,
  fetchNotionPageMarkdown,
  syncKnowledgeItemToNotion,
} from "../notion/client.js";
import {
  parseInstagramExport,
  buildFallbackReelCard,
  normalizeInstagramReelUrl,
} from "../integrations/instagram/json-import.js";
import { defaultCalendarService } from "../services/calendar.js";
import {
  SKILL_TREE_BRANCHES,
  SKILL_TREE_SEED_NODES,
  SKILL_TREE_SEED_EDGES,
} from "../graph/seed-constellation.js";
import { listSongs, listPlaylists, getRecentPlayback } from "../music/store.js";
import { defaultStudyDeckRegistry } from "../modules/study-decks/registry.js";
import { searchGraph, getOrLoadGraph } from "../graph/query.js";
import {
  getStoredInstagramSession,
  getInstagramPauseStatus,
  validateInstagramCookieSafety,
  resumeInstagramPoller,
} from "../integrations/instagram/saved-poller.js";
import { readCalendarSensor } from "../services/sensors.js";
import { setBusyUntil, appendDailyBetLog, parseShorthandOrOverride, recordHumanSignal } from "../services/copilot.js";
import { buildTradeFromCheckin } from "../bot/handlers/message.js";
import { generateSpokenBriefingAudio } from "../services/tts.js";
import { getQStashConfig, isQStashConfigured } from "../services/crons/qstash.js";
import { getPortfolioAnalyticsSummary } from "../services/public-analytics.js";

export const UPSTREAM_TIMEOUT_MS = 5000;
export const DEFAULT_LOCAL_DB_TIMEOUT_MS = 4500;
export const DEFAULT_PUBLIC_BASE_URL = "https://fabric-hq.vercel.app";
const VAULT_TRACKER_FILE = path.resolve(process.cwd(), ".telegram_vault_tracker.json");

function getVaultTelegramUrl(sourceUrl?: string): string | null {
  if (!sourceUrl || !fs.existsSync(VAULT_TRACKER_FILE)) return null;
  try {
    const tracker = JSON.parse(fs.readFileSync(VAULT_TRACKER_FILE, "utf-8"));
    const entry = tracker.archivedUrls?.[sourceUrl];
    return entry?.telegramUrl || null;
  } catch {
    return null;
  }
}

export const COCKPIT_ASSET_ALLOWLIST = new Set([
  "companion",
  "lounge-banner",
  "vault-emblem",
  "nightshift-moon",
  "memory-banner",
  "ops-banner",
  "settings-banner",
  "motif-lantern",
  "motif-mountain",
  "motif-teacup",
  "motif-bell",
  "motif-brush",
  "motif-seal",
  "motif-koi",
  "motif-lotus",
  "motif-compass",
  "icon-192",
  "icon-512",
]);

export function buildWebAppManifest(): string {
  return JSON.stringify(
    {
      name: "Fabric HQ — Imperial Jade & Porcelain",
      short_name: "Fabric HQ",
      description: "Autonomous Aristotelian Digital Twin & Personal Command Console",
      start_url: "/dashboard",
      scope: "/",
      display: "standalone",
      background_color: "#ECEAE3",
      theme_color: "#16684E",
      orientation: "portrait-primary",
      icons: [
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any maskable",
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any maskable",
        },
      ],
      share_target: {
        action: "/dashboard?share=1",
        method: "GET",
        params: {
          title: "title",
          text: "text",
          url: "url",
        },
      },
    },
    null,
    2
  );
}

export function buildServiceWorkerScript(): string {
  return `// Fabric HQ Service Worker (Imperial Jade, Kintsugi Gold & Porcelain PWA)
const CACHE_NAME = 'fabric-hq-shell-v4';
const APP_SHELL = [
  '/dashboard',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/api/dashboard?asset=companion&v=jade4',
  '/api/dashboard?asset=lounge-banner&v=jade4',
  '/api/dashboard?asset=vault-emblem&v=jade4',
  '/api/dashboard?asset=nightshift-moon&v=jade4',
  '/api/dashboard?asset=memory-banner&v=jade4',
  '/api/dashboard?asset=ops-banner&v=jade4',
  '/api/dashboard?asset=settings-banner&v=jade4',
  '/api/dashboard?asset=motif-lantern&v=jade4',
  '/api/dashboard?asset=motif-mountain&v=jade4',
  '/api/dashboard?asset=motif-teacup&v=jade4',
  '/api/dashboard?asset=motif-bell&v=jade4',
  '/api/dashboard?asset=motif-brush&v=jade4',
  '/api/dashboard?asset=motif-seal&v=jade4',
  '/api/dashboard?asset=motif-koi&v=jade4',
  '/api/dashboard?asset=motif-lotus&v=jade4',
  '/api/dashboard?asset=motif-compass&v=jade4'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Static assets: stale-while-revalidate
  if (url.searchParams.has('asset') || url.pathname.endsWith('.png') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req).then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Read-only dashboard shell & view snapshots: network-first with cache fallback
  if (url.pathname === '/dashboard' || url.pathname === '/' || url.searchParams.has('view')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((m) => m || caches.match('/dashboard')))
    );
  }
});
`;
}

export interface CockpitApiOptions {
  cloudBaseUrl?: string;
  apiSecret?: string;
  operatorUserId?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  skipFirestore?: boolean;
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

export function loadCockpitAsset(
  slug: string
): { ok: boolean; bytes?: Buffer; contentType?: string } {
  const clean = String(slug || "").trim().toLowerCase();
  if (!COCKPIT_ASSET_ALLOWLIST.has(clean)) {
    return { ok: false };
  }
  const assetsDir = path.resolve(process.cwd(), "data/cockpit-assets");
  const candidates: Array<{ file: string; mime: string }> = [
    { file: `${clean}.png`, mime: "image/png" },
    { file: `${clean}.jpg`, mime: "image/jpeg" },
    { file: `${clean}.webp`, mime: "image/webp" },
  ];
  for (const c of candidates) {
    const full = path.join(assetsDir, c.file);
    if (fs.existsSync(full)) {
      return { ok: true, bytes: fs.readFileSync(full), contentType: c.mime };
    }
  }
  return { ok: false };
}

function resolveCloudConfig(options: CockpitApiOptions = {}): {
  baseUrl: string;
  apiSecret: string;
  userId: string;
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
  const userId = (
    options.operatorUserId ??
    process.env.TELEGRAM_USER_ID ??
    "1131646846"
  ).trim();
  return { baseUrl, apiSecret, userId };
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
  onError?: (err: string) => void,
  label = "operation"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          onError?.(`${label} timed out after ${timeoutMs}ms`);
          resolve(fallback);
        }, timeoutMs);
      }),
    ]);
  } catch (err) {
    onError?.(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchCloudJson<T = Record<string, unknown>>(
  baseUrl: string,
  apiSecret: string,
  reqPath: string,
  options: {
    method?: "GET" | "POST" | "PUT";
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
    const resp = await fetcher(`${baseUrl}${reqPath}`, {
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

function summarizeSonicMind(songs: any[], playlists: any[], recentPlayback: any[]) {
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
  const recentTracks =
    recentList.length > 0
      ? recentList.slice(0, 8).map((r: any) => ({
          videoId: String(r.videoId),
          title: String(r.title || r.videoId),
          artist: r.uploader ? String(r.uploader) : undefined,
          accessDate: typeof r.accessDate === "number" ? r.accessDate : undefined,
        }))
      : songList.slice(0, 8).map((s) => ({
          videoId: s.id,
          title: s.title,
          artist: s.artist,
          accessDate: s.telemetry?.lastPlayedAt,
        }));
  const topPlaylists = playlistList.slice(0, 6).map((p) => ({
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
  const skipFs = process.env.FABRIC_SKIP_FIRESTORE === "1";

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
    withTimeout(listCronJobs({ limit: 15 }, { skipFirestore: skipFs }), timeoutMs, []),
    withTimeout(readMemoryRecords({ limit: 12 }, { skipFirestore: skipFs }), timeoutMs, []),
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
      sonicMind: summarizeSonicMind(songs, playlists, recentPlayback),
    },
  };
}

const IST_OFFSET_MS = 5.5 * 3600_000;

export function getIstDayStartMs(nowMs: number = Date.now()): number {
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth();
  const d = istNow.getUTCDate();
  return Date.UTC(y, m, d) - IST_OFFSET_MS;
}

export function summarizeTrades(trades: any[], nowMs: number = Date.now()) {
  const dayStartMs = getIstDayStartMs(nowMs);
  const weekAgoMs = nowMs - 7 * 86_400_000;

  let todayFocus = 0;
  let todayTrades = 0;
  let todayEnergySum = 0;
  let weekFocus = 0;
  let weekTrades = 0;
  let weekFacts = 0;

  for (const t of trades) {
    const ts = t.timestamp ? new Date(t.timestamp).getTime() : 0;
    const focus = Number(t.focusActualHours || 0);
    const energy = Number(t.energyDelta || 0);
    if (ts >= dayStartMs) {
      todayFocus += focus;
      todayTrades++;
      todayEnergySum += energy;
    }
    if (ts >= weekAgoMs) {
      weekFocus += focus;
      weekTrades++;
      if (t.factsYield) weekFacts++;
    }
  }

  return {
    today: {
      focusHours: Math.round(todayFocus * 100) / 100,
      tradesCount: todayTrades,
      avgEnergyDelta: todayTrades ? Math.round((todayEnergySum / todayTrades) * 10) / 10 : 0,
    },
    week: {
      focusHours: Math.round(weekFocus * 100) / 100,
      tradesCount: weekTrades,
      factsCount: weekFacts,
    },
  };
}

function computeTodayCalendarFocusHours(events: any[], nowMs: number = Date.now()): number {
  const dayStart = getIstDayStartMs(nowMs);
  const dayEnd = dayStart + 86_400_000;
  let totalMs = 0;
  for (const ev of Array.isArray(events) ? events : []) {
    const startMs = ev?.startTime ? Date.parse(ev.startTime) : NaN;
    const endMs = ev?.endTime ? Date.parse(ev.endTime) : NaN;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const title = String(ev.title || "").toLowerCase();
    const cat = String(ev.category || "").toLowerCase();
    const isFocusLike =
      cat === "focus" ||
      cat === "study" ||
      cat === "trade" ||
      /(focus|deep|study|work|sprint|build|code|iitm|review)/.test(title);
    if (!isFocusLike) continue;
    const overlapStart = Math.max(startMs, dayStart);
    const overlapEnd = Math.min(endMs, dayEnd);
    if (overlapEnd > overlapStart) {
      totalMs += overlapEnd - overlapStart;
    }
  }
  return Math.round((totalMs / 3_600_000) * 100) / 100;
}

export async function getCockpitViewData(
  view: string,
  params: Record<string, string> = {},
  options: CockpitApiOptions = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { baseUrl, apiSecret, userId } = resolveCloudConfig(options);
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const dbTimeoutMs = Math.max(options.timeoutMs ?? DEFAULT_LOCAL_DB_TIMEOUT_MS, DEFAULT_LOCAL_DB_TIMEOUT_MS);
  const fetcher = options.fetcher ?? globalThis.fetch;
  const skipFs = Boolean(options.skipFirestore) || process.env.FABRIC_SKIP_FIRESTORE === "1";

  switch (view) {
    case "overview": {
      const [
        healthRes,
        logsRes,
        questsRes,
        approvalsRes,
        userState,
        activeSession,
        recentTrades,
        crons,
        songs,
        playlists,
        recentPlayback,
        calendar,
        portfolioAnalytics,
      ] = await Promise.all([
        baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/health", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/logs/recent?limit=15", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/quests", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/approvals?status=pending", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        skipFs ? Promise.resolve(null) : withTimeout(getUserState(userId), timeoutMs, null),
        skipFs ? Promise.resolve(null) : withTimeout(getActiveSession(userId), timeoutMs, null),
        skipFs ? Promise.resolve([]) : withTimeout(getRecentTrades(userId, 25), dbTimeoutMs, []),
        withTimeout(listCronJobs({ limit: 15 }, { skipFirestore: skipFs }), dbTimeoutMs, []),
        withTimeout(listSongs(), timeoutMs, []),
        withTimeout(listPlaylists(), timeoutMs, []),
        withTimeout(getRecentPlayback(5), timeoutMs, []),
        withTimeout(readCalendarSensor({ fetcher }), timeoutMs, { available: false, payload: [] } as any),
        withTimeout(getPortfolioAnalyticsSummary(7, { skipFirestore: skipFs }), timeoutMs, null),
      ]);

      const tradesList = Array.isArray(recentTrades) ? recentTrades : [];
      const tradeSummary = summarizeTrades(tradesList);
      const calendarEvents = Array.isArray(calendar?.payload) ? calendar.payload : [];
      const todayCalendarFocusHours = computeTodayCalendarFocusHours(calendarEvents);
      const activeElapsedMinutes = activeSession?.startedAt
        ? Math.max(0, Math.round((Date.now() - new Date(activeSession.startedAt).getTime()) / 60_000))
        : 0;
      const sonic = summarizeSonicMind(songs, playlists, recentPlayback);

      // Build unified chronological activity stream
      const stream: Array<{
        kind: string;
        at: string;
        title: string;
        detail: string;
      }> = [];

      for (const t of tradesList.slice(0, 8)) {
        stream.push({
          kind: "trade",
          at: t.timestamp ? new Date(t.timestamp).toISOString() : new Date().toISOString(),
          title: `${t.moduleName} (+${t.focusActualHours}h)`,
          detail: String(t.factsYield || t.notes || t.tradeType),
        });
      }
      const cloudLogs = ((logsRes.data as any)?.logs || []) as Array<any>;
      for (const l of cloudLogs.slice(0, 8)) {
        stream.push({
          kind: "cloud",
          at: String(l.created_at || new Date().toISOString()),
          title: String(l.kind || "cloud_event"),
          detail: String(l.detail || ""),
        });
      }
      for (const c of (Array.isArray(crons) ? crons : []).slice(0, 8)) {
        if (c.lastRunAt) {
          stream.push({
            kind: "cron",
            at: String(c.lastRunAt),
            title: `Cron: ${c.title}`,
            detail: `${c.lastStatus || "ok"} · next ${c.nextRunAt ? new Date(c.nextRunAt).toLocaleString() : "none"}`,
          });
        }
      }
      for (const tr of sonic.recentTracks.slice(0, 4)) {
        if (tr.accessDate) {
          stream.push({
            kind: "music",
            at: new Date(tr.accessDate).toISOString(),
            title: `Played: ${tr.title}`,
            detail: tr.artist || "FabricPipe",
          });
        }
      }
      stream.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

      return {
        status: 200,
        body: {
          ok: true,
          view: "overview",
          generatedAt: new Date().toISOString(),
          cloud: {
            configured: Boolean(baseUrl),
            reachable: Boolean(healthRes.ok),
            health: healthRes.ok ? healthRes.data : null,
            pendingApprovalsCount: Array.isArray((approvalsRes.data as any)?.approvals)
              ? (approvalsRes.data as any).approvals.length
              : 0,
            questsCount: Array.isArray((questsRes.data as any)?.quests)
              ? (questsRes.data as any).quests.length
              : 0,
          },
          operator: {
            userId,
            activeSession: activeSession
              ? {
                  taskDescription: activeSession.taskDescription,
                  startedAt: activeSession.startedAt,
                  focusExpectedHours: activeSession.focusExpectedHours,
                  elapsedMinutes: activeElapsedMinutes,
                }
              : null,
            lastHumanSignalAt: (userState as any)?.lastHumanSignalAt ?? null,
            busyUntil: (userState as any)?.busyUntil ?? null,
            voiceBriefings: (userState as any)?.voiceBriefings !== false,
            totalFocusHours: userState?.totalFocusHours ?? 0,
            totalFactsAcquired: userState?.totalFactsAcquired ?? 0,
            averageEnergyDelta: userState?.averageEnergyDelta ?? 0,
          },
          trades: {
            summary: {
              ...tradeSummary,
              today: {
                ...tradeSummary.today,
                calendarFocusHours: todayCalendarFocusHours,
              },
            },
            recent: tradesList.slice(0, 10),
          },
          calendar: {
            available: Boolean(calendar?.available),
            events: calendarEvents.slice(0, 6),
          },
          sonicMind: sonic,
          portfolioAnalytics,
          stream: stream.slice(0, 20),
        },
      };
    }

    case "twin": {
      const [questsRes, quotasRes, approvalsRes, skillsRes, filesRes, logsRes, healthRes] =
        await Promise.all([
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/quests", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/quotas", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/approvals", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/skills", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/workspace/files", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/logs/recent?limit=30", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/health", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        ]);

      return {
        status: 200,
        body: {
          ok: true,
          view: "twin",
          cloudReachable: Boolean(healthRes.ok),
          health: healthRes.ok ? healthRes.data : null,
          quests: (questsRes.data as any)?.quests ?? [],
          recentRuns: (questsRes.data as any)?.recentRuns ?? [],
          quotas: quotasRes.data ?? null,
          approvals: (approvalsRes.data as any)?.approvals ?? [],
          skills: (skillsRes.data as any)?.skills ?? [],
          workspaceFiles: (filesRes.data as any)?.files ?? [],
          logs: (logsRes.data as any)?.logs ?? [],
          sensors: (logsRes.data as any)?.sensors ?? [],
        },
      };
    }

    case "knowledge": {
      const q = (params.q ?? "").trim();
      const quadrant = (params.quadrant ?? "").trim().toLowerCase();
      const category = (params.category ?? "").trim().toLowerCase();
      const tag = (params.tag ?? "").trim().toLowerCase();
      const sourceFilter = (params.source ?? "all").trim().toLowerCase();
      const limit = Math.max(1, Math.min(100, Number(params.limit || "24")));
      const offset = Math.max(0, Number(params.offset || "0"));
      const includeSuperseded = params.includeSuperseded !== "false";
      const errors: string[] = [];
      const notionConfigured = isNotionConfigured();
      const shouldQueryNotion = notionConfigured && sourceFilter !== "graph" && !skipFs;

      const [searchRes, fullGraph, exploreRes, notionRes] = await Promise.all([
        sourceFilter === "notion"
          ? Promise.resolve({ nodes: [], edges: [] } as any)
          : withTimeout(
              searchGraph(q || "focus flow systems", 120, { includeRecentOverlay: !skipFs }),
              dbTimeoutMs,
              { nodes: [], edges: [] } as any,
              (e) => errors.push(e),
              "searchGraph"
            ),
        sourceFilter === "notion"
          ? Promise.resolve({ nodes: [], edges: [], clusters: [], metadata: {} } as any)
          : withTimeout(
              getOrLoadGraph(),
              dbTimeoutMs,
              { nodes: [], edges: [], clusters: [], metadata: {} } as any,
              (e) => errors.push(e),
              "getOrLoadGraph"
            ),
        baseUrl
          ? fetchCloudJson(
              baseUrl,
              apiSecret,
              `/graph/explore?q=${encodeURIComponent(q)}&includeSuperseded=${includeSuperseded}&limit=60`,
              { timeoutMs, fetcher }
            )
          : Promise.resolve({ ok: false, status: 0, data: null, error: undefined as string | undefined }),
        shouldQueryNotion
          ? withTimeout(
              queryNotionKnowledgeDatabase({ query: q || undefined, category: category || undefined, limit: 40 }),
              Math.min(timeoutMs, 4500),
              { items: [], nextCursor: null, hasMore: false },
              (e) => errors.push(e),
              "notionVault"
            )
          : Promise.resolve({ items: [], nextCursor: null, hasMore: false }),
      ]);

      if (baseUrl && !exploreRes.ok) {
        errors.push(`cloud_graph: ${exploreRes.error ?? "unavailable"}`);
      }

      const sourceNodes = q ? searchRes.nodes || [] : fullGraph.nodes || [];
      const graphItems: Array<Record<string, any>> =
        sourceFilter === "notion"
          ? []
          : sourceNodes.map((n: any) => {
              const sourceUrl = String(n.properties?.sourceUrl || "");
              const tgUrl =
                getVaultTelegramUrl(sourceUrl) ||
                String(n.properties?.telegramStreamUrl || n.properties?.telegramUrl || n.properties?.streamUrl || "");
              return {
                id: n.id,
                title: n.label || n.title || n.id,
                type: n.type || "concept",
                description: n.description || "",
                quadrant: String(n.properties?.quadrant || ""),
                category: String(n.properties?.category || n.type || ""),
                tags: Array.isArray(n.properties?.tags) ? n.properties.tags : [],
                takeaway: String(n.properties?.actionableTakeaway || ""),
                sourceUrl,
                notionUrl: String(n.properties?.notionUrl || ""),
                telegramUrl: tgUrl,
                author: String(n.properties?.author || ""),
                source: "graph",
              };
            });

      // Merge & deduplicate Notion live items with Graph items by normalized URL or title
      const notionItems = Array.isArray(notionRes.items) ? notionRes.items : [];
      const seenKeys = new Map<string, Record<string, any>>();
      const normKey = (it: Record<string, any>) => {
        const u = String(it.sourceUrl || "").trim().toLowerCase().replace(/\/+$/, "");
        if (u) return `url:${u}`;
        return `title:${String(it.title || "").trim().toLowerCase()}`;
      };
      let items: Array<Record<string, any>> = [];
      for (const it of notionItems) {
        const k = normKey(it);
        seenKeys.set(k, it);
        items.push(it);
      }
      for (const it of graphItems) {
        const k = normKey(it);
        const existing = seenKeys.get(k);
        if (existing) {
          existing.source = "both";
          if (!existing.telegramUrl && it.telegramUrl) existing.telegramUrl = it.telegramUrl;
          if (!existing.quadrant && it.quadrant) existing.quadrant = it.quadrant;
          if (!existing.author && it.author) existing.author = it.author;
        } else {
          seenKeys.set(k, it);
          items.push(it);
        }
      }

      if (quadrant) {
        items = items.filter((it) => String(it.quadrant || "").toLowerCase() === quadrant);
      }
      if (category) {
        items = items.filter(
          (it) => String(it.category || "").toLowerCase() === category || String(it.type || "").toLowerCase() === category
        );
      }
      if (tag) {
        items = items.filter((it) =>
          (it.tags || []).some((t: string) => String(t).toLowerCase().includes(tag))
        );
      }

      const total = items.length;
      const paged = items.slice(offset, offset + limit);

      const rawExplore = (exploreRes.ok && exploreRes.data ? exploreRes.data : { nodes: [], edges: [] }) as {
        nodes?: Array<Record<string, any>>;
        edges?: Array<Record<string, any>>;
      };
      const liveNodes = Array.isArray(rawExplore.nodes) ? rawExplore.nodes : [];
      const liveEdges = Array.isArray(rawExplore.edges) ? rawExplore.edges : [];
      const branchById = new Map(SKILL_TREE_SEED_NODES.map((n) => [n.id, n.branch]));
      const seededFallback = liveNodes.length < 1;

      let mergedNodes: Array<Record<string, any>> = [];
      let mergedEdges: Array<Record<string, any>> = [];
      if (seededFallback) {
        mergedNodes = SKILL_TREE_SEED_NODES.map((n) => ({
          ...n,
          sessions_count: 0,
          seeded: true,
        }));
        mergedEdges = SKILL_TREE_SEED_EDGES.map((e) => ({
          ...e,
          superseded_at: null,
          seeded: true,
        }));
      } else {
        const nodeMap = new Map<string, Record<string, any>>();
        for (const sn of SKILL_TREE_SEED_NODES) {
          nodeMap.set(sn.id, { ...sn, sessions_count: 0, seeded: true });
        }
        for (const ln of liveNodes) {
          const id = String(ln.id || "");
          if (!id) continue;
          const prev = nodeMap.get(id) || {};
          nodeMap.set(id, {
            ...prev,
            ...ln,
            branch: ln.branch || branchById.get(id) || "systems",
            seeded: false,
          });
        }
        mergedNodes = Array.from(nodeMap.values());
        const edgeSeen = new Set<string>();
        for (const e of [...liveEdges, ...SKILL_TREE_SEED_EDGES]) {
          const k = `${e.source_id}::${e.relation}::${e.target_id}`;
          if (!edgeSeen.has(k)) {
            edgeSeen.add(k);
            mergedEdges.push(e);
          }
        }
      }

      return {
        status: 200,
        body: {
          ok: true,
          view: "knowledge",
          q,
          total,
          offset,
          limit,
          source: sourceFilter === "notion" ? "notion" : q ? "searchGraph" : "fullGraph",
          notionConfigured,
          notionCount: notionItems.length,
          items: paged,
          clusters: (fullGraph.clusters || []).slice(0, 24),
          biTemporalGraph: {
            nodes: mergedNodes,
            edges: mergedEdges,
            branches: SKILL_TREE_BRANCHES,
            seededFallback,
            liveNodeCount: liveNodes.length,
          },
          errors,
        },
      };
    }

    case "memory": {
      const domain = (params.domain ?? "").trim() || undefined;
      const errors: string[] = [];
      const [records, betLog] = await Promise.all([
        withTimeout(
          readMemoryRecords({ domain, limit: 50 }, { skipFirestore: skipFs }),
          dbTimeoutMs,
          [],
          (e) => errors.push(e),
          "readMemoryRecords"
        ),
        withTimeout(
          readMemoryRecords({ domain: "ops", key: "daily_bet_log_active", limit: 1 }, { skipFirestore: skipFs }),
          dbTimeoutMs,
          [],
          (e) => errors.push(e),
          "dailyBetLog"
        ),
      ]);

      const studyDecks = (() => {
        try {
          return defaultStudyDeckRegistry.listDecks();
        } catch {
          return [];
        }
      })();

      return {
        status: 200,
        body: {
          ok: true,
          view: "memory",
          records,
          studyDecks,
          dailyBetLog: betLog[0] ?? null,
          errors,
        },
      };
    }

    case "ops": {
      const errors: string[] = [];
      let cronLoadError: string | null = null;
      const [crons, logsRes, igSession, igPause, songs, playlists, recentPlayback, calendar] =
        await Promise.all([
          withTimeout(
            listCronJobs({ limit: 50 }, { skipFirestore: skipFs }),
            dbTimeoutMs,
            [],
            (e) => {
              cronLoadError = e;
              errors.push(e);
            },
            "listCronJobs"
          ),
          baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/logs/recent?limit=30", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
          skipFs ? Promise.resolve(null) : withTimeout(getStoredInstagramSession(), dbTimeoutMs, null, (e) => errors.push(e), "igSession"),
          skipFs ? Promise.resolve({ paused: false, pausedUntil: null, pausedReason: null }) : withTimeout(getInstagramPauseStatus(), dbTimeoutMs, { paused: false, pausedUntil: null, pausedReason: null }, (e) => errors.push(e), "igPause"),
          withTimeout(listSongs(), dbTimeoutMs, [], (e) => errors.push(e), "listSongs"),
          withTimeout(listPlaylists(), dbTimeoutMs, [], (e) => errors.push(e), "listPlaylists"),
          withTimeout(getRecentPlayback(10), dbTimeoutMs, [], (e) => errors.push(e), "getRecentPlayback"),
          withTimeout(
            defaultCalendarService
              .fetchLiveEvents({
                timeMin: new Date(getIstDayStartMs()),
                timeMax: new Date(Date.now() + 7 * 86_400_000),
                limit: 40,
                fetcher,
              })
              .then((events) => ({ available: true, payload: events })),
            timeoutMs,
            { available: false, payload: [] } as any,
            (e) => errors.push(e),
            "calendar"
          ),
        ]);

      const igSafety = validateInstagramCookieSafety(igSession);
      const qstashCallbackUrl = getQStashConfig().callbackUrl;
      const qstashDomainWarning = qstashCallbackUrl.includes("fabric-one-sage");

      return {
        status: 200,
        body: {
          ok: true,
          view: "ops",
          crons,
          cronLoadError,
          qstashConfigured: isQStashConfigured(),
          qstashCallbackUrl,
          qstashDomainWarning,
          errors,
          logs: (logsRes.data as any)?.logs ?? [],
          sensors: (logsRes.data as any)?.sensors ?? [],
          lastOodaAt: (logsRes.data as any)?.lastOodaAt ?? null,
          lastOodaAction: (logsRes.data as any)?.lastOodaAction ?? null,
          hoursSinceHumanSignal: (logsRes.data as any)?.hoursSinceHumanSignal ?? null,
          instagram: {
            configured: Boolean(igSession?.sessionId),
            safe: igSafety.safe,
            missing: igSafety.missing,
            paused: igPause.paused,
            pausedUntil: igPause.pausedUntil ?? null,
            pausedReason: igPause.pausedReason ?? null,
          },
          sonicMind: summarizeSonicMind(songs, playlists, recentPlayback),
          calendar: {
            available: Boolean(calendar?.available),
            events: Array.isArray(calendar?.payload) ? calendar.payload : [],
          },
        },
      };
    }

    case "settings": {
      const [healthRes, userState] = await Promise.all([
        baseUrl ? fetchCloudJson(baseUrl, apiSecret, "/health", { timeoutMs, fetcher }) : Promise.resolve({ ok: false, status: 0, data: null }),
        skipFs ? Promise.resolve(null) : withTimeout(getUserState(userId), timeoutMs, null),
      ]);
      const publicUrl = (
        process.env.FABRIC_PUBLIC_URL ||
        process.env.FABRIC_VERCEL_URL ||
        DEFAULT_PUBLIC_BASE_URL
      )
        .trim()
        .replace(/\/+$/, "");

      const qstashCallbackUrl = getQStashConfig().callbackUrl;
      const qstashDomainWarning = qstashCallbackUrl.includes("fabric-one-sage");

      return {
        status: 200,
        body: {
          ok: true,
          view: "settings",
          publicUrl,
          cloudConfigured: Boolean(baseUrl),
          cloudReachable: Boolean(healthRes.ok),
          qstashConfigured: isQStashConfigured(),
          qstashCallbackUrl,
          qstashDomainWarning,
          telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_USER_ID),
          voiceBriefings: (userState as any)?.voiceBriefings !== false,
          voiceMode: Boolean((userState as any)?.voiceMode),
          voiceName: (userState as any)?.voiceName || "en-US-ChristopherNeural",
          cloudVoiceBriefings: (healthRes.data as any)?.voiceBriefingsEnabled !== false,
        },
      };
    }

    default:
      return { status: 400, body: { ok: false, error: `Unknown view: ${view}` } };
  }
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
  const { baseUrl, apiSecret, userId } = resolveCloudConfig(options);
  const timeoutMs = Math.max(options.timeoutMs ?? UPSTREAM_TIMEOUT_MS, 10_000);
  const fetcher = options.fetcher ?? globalThis.fetch;

  const requireCloud = () => {
    if (!baseUrl) {
      return {
        status: 503,
        body: { ok: false, error: "FABRIC_CLOUD_BRAIN_URL is not configured" },
      };
    }
    return null;
  };

  switch (action) {
    // ── 4F & Quick Controls ──
    case "log_trade": {
      const text = String(payload.text ?? payload.summary ?? "").trim();
      if (!text) {
        return { status: 400, body: { ok: false, error: "Field 'text' is required" } };
      }
      const parsed = parseShorthandOrOverride(text);
      await recordHumanSignal(userId, "console_quick_log").catch(() => {});
      await appendDailyBetLog(text).catch(() => {});
      const tradeInput =
        parsed && parsed.kind === "checkin"
          ? buildTradeFromCheckin(userId, parsed.summary, parsed.tokens)
          : {
              userId,
              timestamp: new Date(),
              moduleName: String(payload.moduleName || "Console Log"),
              tradeType: (payload.tradeType as any) || "builder",
              focusActualHours: Number(payload.focusActualHours || 0.5),
              factsYield: text.slice(0, 180),
              fundsCost: 0,
              fundsYield: 0,
              energyDelta: Number(payload.energyDelta ?? 1),
              tags: ["console", "quick-log"],
              notes: text,
            };
      if (options.skipFirestore || process.env.FABRIC_SKIP_FIRESTORE === "1") {
        return { status: 200, body: { ok: true, trade: tradeInput, dryRun: true } };
      }
      try {
        const tradeId = await createTrade(tradeInput);
        return { status: 200, body: { ok: true, tradeId, trade: tradeInput } };
      } catch (err) {
        return {
          status: 500,
          body: { ok: false, error: err instanceof Error ? err.message : String(err) },
        };
      }
    }

    case "silence_set": {
      const mins = Math.max(5, Math.min(720, Number(payload.minutes ?? 60)));
      const untilIso = await setBusyUntil(userId, mins);
      return { status: 200, body: { ok: true, minutes: mins, busyUntil: untilIso } };
    }

    case "voice_toggle": {
      const enabled = payload.enabled !== false;
      if (!options.skipFirestore && process.env.FABRIC_SKIP_FIRESTORE !== "1" && db) {
        await db.collection("userState").doc(userId).set({ voiceBriefings: enabled }, { merge: true }).catch(() => {});
      }
      let cloudSynced = false;
      if (baseUrl) {
        const cRes = await fetchCloudJson(baseUrl, apiSecret, "/twin/voice-settings", {
          method: "POST",
          body: { enabled },
          timeoutMs,
          fetcher,
        });
        cloudSynced = cRes.ok;
      }
      return { status: 200, body: { ok: true, enabled, cloudSynced } };
    }

    case "voice_preview": {
      const text =
        String(payload.text ?? "").trim() ||
        "Fabric HQ audio check complete. Your cozy command console and Deepgram Aura spoken briefings are live.";
      try {
        const audio = await generateSpokenBriefingAudio(text, {
          cloudBridgeOptions: { baseUrl, apiSecret },
          fetcher,
        });
        return {
          status: 200,
          body: {
            ok: true,
            provider: audio.provider,
            mimeType: audio.mimeType,
            filename: audio.filename,
            audioBase64: audio.buffer.toString("base64"),
          },
        };
      } catch (err) {
        return {
          status: 502,
          body: { ok: false, error: err instanceof Error ? err.message : String(err) },
        };
      }
    }

    // ── Cloud Brain & Digital Twin ──
    case "approve":
    case "reject": {
      const missing = requireCloud();
      if (missing) return missing;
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
      const missing = requireCloud();
      if (missing) return missing;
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

    case "quest_status":
    case "quest_update": {
      const missing = requireCloud();
      if (missing) return missing;
      const body: Record<string, unknown> = { slug: payload.slug };
      if (payload.status !== undefined) body.status = payload.status;
      if (payload.priority !== undefined) body.priority = Number(payload.priority);
      if (payload.title !== undefined) body.title = payload.title;
      if (payload.kind !== undefined) body.kind = payload.kind;
      if (payload.goal !== undefined) body.goal = payload.goal;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/quests", {
        method: "POST",
        body,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_delete": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/quests", {
        method: "POST",
        body: { slug: payload.slug, status: "paused" },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "quest_run": {
      const missing = requireCloud();
      if (missing) return missing;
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
      const missing = requireCloud();
      if (missing) return missing;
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

    case "twin_night_shift": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/twin/night-shift", {
        method: "POST",
        body: payload,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "twin_feedback": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/twin/feedback", {
        method: "POST",
        body: payload,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "twin_trigger_night_shift": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/twin/night-shift/trigger", {
        method: "POST",
        body: { dryRun: payload.dryRun === true },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "twin_trigger_morning": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/twin/morning-report/trigger", {
        method: "POST",
        body: { dryRun: payload.dryRun === true },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "workspace_read": {
      const missing = requireCloud();
      if (missing) return missing;
      const filePath = String(payload.path ?? "").trim();
      if (!filePath) return { status: 400, body: { ok: false, error: "Missing 'path'" } };
      const res = await fetchCloudJson(
        baseUrl,
        apiSecret,
        `/workspace/file?path=${encodeURIComponent(filePath)}`,
        { method: "GET", timeoutMs, fetcher }
      );
      return {
        status: res.ok ? 200 : res.status || 404,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "workspace_write": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/workspace/file", {
        method: "POST",
        body: { path: payload.path, content: payload.content },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "dream_run": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/dream/run", {
        method: "POST",
        body: { dryRun: payload.dryRun === true },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "graph_link": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/graph/edge", {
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

    case "graph_supersede": {
      const missing = requireCloud();
      if (missing) return missing;
      const res = await fetchCloudJson(baseUrl, apiSecret, "/graph/edge/supersede", {
        method: "POST",
        body: payload,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "graph_seed_defaults": {
      const missing = requireCloud();
      if (missing) return missing;
      let nodesUpserted = 0;
      let edgesLinked = 0;
      for (const node of SKILL_TREE_SEED_NODES) {
        const nr = await fetchCloudJson(baseUrl, apiSecret, "/graph/node", {
          method: "POST",
          body: { ...node, recordHumanSignal: false },
          timeoutMs,
          fetcher,
        });
        if (nr.ok) nodesUpserted++;
      }
      for (const edge of SKILL_TREE_SEED_EDGES) {
        const er = await fetchCloudJson(baseUrl, apiSecret, "/graph/edge", {
          method: "POST",
          body: { ...edge },
          timeoutMs,
          fetcher,
        });
        if (er.ok) edgesLinked++;
      }
      return {
        status: 200,
        body: {
          ok: true,
          nodesUpserted,
          edgesLinked,
          totalSeedNodes: SKILL_TREE_SEED_NODES.length,
          totalSeedEdges: SKILL_TREE_SEED_EDGES.length,
        },
      };
    }

    case "graph_node_create": {
      const id = String(payload.id || payload.title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48);
      const title = String(payload.title || "").trim();
      if (!id || !title) {
        return { status: 400, body: { ok: false, error: "Fields 'title' (and valid slug) are required" } };
      }
      const nodeBody = {
        id,
        title,
        branch: String(payload.branch || "systems"),
        state: String(payload.state || "incubating"),
        level: Math.max(1, Math.min(3, Number(payload.level || 1))),
        evolution_status: String(payload.evolution_status || "experiment"),
        what_works: String(payload.what_works || ""),
        failure_mode: String(payload.failure_mode || ""),
        next_atom: String(payload.next_atom || "Spend 5 focused minutes exploring this node"),
        tags: Array.isArray(payload.tags)
          ? payload.tags
          : String(payload.tags || "")
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
        refs: [],
        recordHumanSignal: false,
      };
      if (!baseUrl) {
        return { status: 200, body: { ok: true, node: nodeBody, localOnly: true } };
      }
      const res = await fetchCloudJson(baseUrl, apiSecret, "/graph/node", {
        method: "POST",
        body: nodeBody,
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 201 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "graph_node_touch": {
      const id = String(payload.id || "").trim();
      if (!id) {
        return { status: 400, body: { ok: false, error: "Field 'id' is required" } };
      }
      const touchedAt = new Date().toISOString();
      if (!baseUrl) {
        return { status: 200, body: { ok: true, id, last_touched_at: touchedAt, localOnly: true } };
      }
      const res = await fetchCloudJson(baseUrl, apiSecret, "/graph/node", {
        method: "POST",
        body: {
          id,
          increment_sessions: true,
          last_touched_at: touchedAt,
          recordHumanSignal: true,
        },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 200 : res.status || 502,
        body: res.ok
          ? { ok: true, id, last_touched_at: touchedAt, ...((res.data as Record<string, unknown>) || {}) }
          : { ok: false, error: res.error },
      };
    }

    case "ooda_dry_run": {
      const missing = requireCloud();
      if (missing) return missing;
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

    // ── Knowledge & Memory ──
    case "kb_to_quest": {
      const missing = requireCloud();
      if (missing) return missing;
      const title = String(payload.title || "Vault Quest").trim().slice(0, 80);
      const slug = `kb-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}`;
      const goal = String(
        payload.goal || payload.takeaway || payload.description || `Explore and operationalize: ${title}`
      ).trim();
      const res = await fetchCloudJson(baseUrl, apiSecret, "/quests", {
        method: "POST",
        body: {
          slug,
          title,
          kind: "deep_research",
          goal,
          status: "queued",
          priority: 8,
        },
        timeoutMs,
        fetcher,
      });
      return {
        status: res.ok ? 201 : res.status || 502,
        body: (res.data as Record<string, unknown>) ?? { ok: false, error: res.error },
      };
    }

    case "kb_to_memory":
    case "memory_write": {
      const domain = String(payload.domain || "research").trim();
      const key = String(payload.key || `note_${Date.now().toString(36)}`).trim();
      const title = String(payload.title || key).trim();
      const content = String(payload.content || payload.takeaway || payload.description || "").trim();
      if (!content) {
        return { status: 400, body: { ok: false, error: "Field 'content' is required" } };
      }
      const res = await writeMemoryRecord(
        {
          domain,
          key,
          title,
          content,
          type: String(payload.type || "fact"),
          sync_to_notion: Boolean(payload.syncToNotion ?? payload.sync_to_notion),
          source_urls: Array.isArray(payload.sourceUrls) ? (payload.sourceUrls as string[]) : undefined,
        },
        { skipFirestore: Boolean(options.skipFirestore) || process.env.FABRIC_SKIP_FIRESTORE === "1" }
      );
      return { status: 200, body: { ok: true, ...res } };
    }

    case "memory_delete": {
      const domain = String(payload.domain || "").trim();
      const key = String(payload.key || "").trim();
      if (!domain || !key) {
        return { status: 400, body: { ok: false, error: "Fields 'domain' and 'key' are required" } };
      }
      const deleted = await deleteMemoryRecord(
        { domain, key },
        { skipFirestore: Boolean(options.skipFirestore) || process.env.FABRIC_SKIP_FIRESTORE === "1" }
      );
      return { status: 200, body: { ok: true, deleted } };
    }

    // ── Ops & Pipelines ──
    case "cron_create": {
      try {
        const res = await createCronJob(payload as any);
        return { status: 201, body: { ok: true, ...res } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "cron_update": {
      const id = String(payload.id || payload.key || "").trim();
      if (!id) return { status: 400, body: { ok: false, error: "Missing cron 'id'" } };
      try {
        const updated = await updateCronJob(id, payload as any);
        return { status: 200, body: { ok: true, job: updated } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "cron_toggle": {
      const id = String(payload.id || payload.key || "").trim();
      if (!id) return { status: 400, body: { ok: false, error: "Missing cron 'id'" } };
      try {
        const existing = await getCronJob(id);
        if (!existing) return { status: 404, body: { ok: false, error: "Cron not found" } };
        const updated = await updateCronJob(existing.id, { enabled: !existing.enabled });
        return { status: 200, body: { ok: true, job: updated } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "cron_snooze": {
      const id = String(payload.id || payload.key || "").trim();
      const duration = String(payload.duration || "+30m");
      if (!id) return { status: 400, body: { ok: false, error: "Missing cron 'id'" } };
      try {
        const res = await snoozeCronJob(id, duration);
        return { status: 200, body: { ok: true, ...res } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "cron_trigger": {
      const id = String(payload.id || payload.key || "").trim();
      if (!id) return { status: 400, body: { ok: false, error: "Missing cron 'id'" } };
      try {
        const res = await triggerCronJobNow(id, { dryRun: payload.dryRun === true });
        return { status: 200, body: { ok: true, result: res } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "cron_delete": {
      const id = String(payload.id || payload.key || "").trim();
      if (!id) return { status: 400, body: { ok: false, error: "Missing cron 'id'" } };
      try {
        const res = await deleteCronJob(id);
        return { status: 200, body: { ok: true, ...res } };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { status: msg.toLowerCase().includes("timed out") ? 504 : 502, body: { ok: false, error: msg } };
      }
    }

    case "ig_sync_now": {
      const res = await triggerCronJobNow("ig_auto_sync", { dryRun: payload.dryRun === true });
      return { status: 200, body: { ok: true, result: res } };
    }

    case "ig_resume": {
      await resumeInstagramPoller();
      return { status: 200, body: { ok: true, resumed: true } };
    }

    // ── Notion SDK Page Reader ──
    case "notion_page_read": {
      const pageIdOrUrl = String(payload.pageId || payload.notionUrl || payload.id || "").trim();
      if (!pageIdOrUrl) {
        return { status: 400, body: { ok: false, error: "Missing 'pageId' or 'notionUrl'" } };
      }
      const res = await fetchNotionPageMarkdown(pageIdOrUrl);
      return { status: res.ok ? 200 : 404, body: res as unknown as Record<string, unknown> };
    }

    // ── Live Focus Session Timer ──
    case "focus_session_start": {
      const taskDescription = String(payload.taskDescription || payload.task || "Deep Focus Block").trim();
      const focusExpectedHours = Math.max(0.25, Math.min(8, Number(payload.focusExpectedHours || 1)));
      const startedAt = new Date();
      if (!options.skipFirestore && process.env.FABRIC_SKIP_FIRESTORE !== "1") {
        await startSession({
          userId,
          taskDescription,
          startedAt,
          focusExpectedHours,
          tags: ["console", "focus-timer"],
        });
      }
      await recordHumanSignal(userId, "focus_session_start").catch(() => {});
      return {
        status: 200,
        body: {
          ok: true,
          activeSession: {
            taskDescription,
            startedAt: startedAt.toISOString(),
            focusExpectedHours,
            elapsedMinutes: 0,
          },
        },
      };
    }

    case "focus_session_stop": {
      const skipFs = Boolean(options.skipFirestore) || process.env.FABRIC_SKIP_FIRESTORE === "1";
      const existing = skipFs ? null : await getActiveSession(userId).catch(() => null);
      const startedMs = existing?.startedAt
        ? new Date(existing.startedAt).getTime()
        : payload.startedAt
          ? Date.parse(String(payload.startedAt))
          : Date.now() - 30 * 60_000;
      const elapsedHours = Math.max(0.08, Math.round(((Date.now() - startedMs) / 3_600_000) * 100) / 100);
      const desc = String(payload.summary || existing?.taskDescription || "Deep Focus Session").trim();
      const tradeInput = {
        userId,
        timestamp: new Date(),
        moduleName: "Focus Timer",
        tradeType: "builder" as const,
        focusActualHours: elapsedHours,
        factsYield: desc.slice(0, 180),
        fundsCost: 0,
        fundsYield: 0,
        energyDelta: Number(payload.energyDelta ?? 1),
        tags: ["console", "focus-timer"],
        notes: `Completed timed focus session (${Math.round(elapsedHours * 60)}m): ${desc}`,
      };
      if (!skipFs) {
        await createTrade(tradeInput).catch(() => {});
        await clearSession(userId).catch(() => {});
      }
      return {
        status: 200,
        body: { ok: true, elapsedHours, trade: tradeInput },
      };
    }

    // ── Interactive Study Decks Runner ──
    case "study_deck_load": {
      const deckId = String(payload.deckId || payload.id || "").trim();
      if (!deckId) {
        return { status: 400, body: { ok: false, error: "Missing 'deckId'" } };
      }
      const deck = defaultStudyDeckRegistry.resolveDeck(deckId);
      if (!deck) {
        return { status: 404, body: { ok: false, error: `Study deck not found: ${deckId}` } };
      }
      const bank = defaultStudyDeckRegistry.loadDeckQuestions(deck.id) || {
        title: deck.title,
        questions: [],
      };
      return {
        status: 200,
        body: {
          ok: true,
          deck,
          bank: {
            title: bank.title,
            total: bank.questions.length,
            questions: bank.questions.slice(0, 60),
          },
        },
      };
    }

    // ── Sensor Refresh (Cloud Brain + GitHub REST + Calendar) ──
    case "sensor_refresh": {
      const username = (process.env.GITHUB_USERNAME || "holy-script").trim();
      const ghHeaders: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "Fabric-HQ-Console",
      };
      if (process.env.GITHUB_TOKEN) {
        ghHeaders["Authorization"] = `Bearer ${process.env.GITHUB_TOKEN}`;
      }

      const [cloudRefresh, ghEvents, calEvents] = await Promise.all([
        baseUrl
          ? fetchCloudJson(baseUrl, apiSecret, "/sensors/refresh", {
              method: "POST",
              body: {},
              timeoutMs: 6000,
              fetcher,
            })
          : Promise.resolve({ ok: false, status: 0, data: null }),
        withTimeout(
          fetcher(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=8`, {
            headers: ghHeaders,
          }).then(async (r) => (r.ok ? ((await r.json()) as any[]) : [])),
          5000,
          []
        ),
        withTimeout(
          defaultCalendarService.fetchLiveEvents({
            timeMin: new Date(getIstDayStartMs()),
            timeMax: new Date(Date.now() + 7 * 86_400_000),
            limit: 40,
            fetcher,
          }),
          5000,
          []
        ),
      ]);

      const recentCommits = (Array.isArray(ghEvents) ? ghEvents : [])
        .filter((e) => e?.type === "PushEvent" || e?.type === "PullRequestEvent" || e?.type === "CreateEvent")
        .slice(0, 6)
        .map((e) => ({
          type: String(e.type),
          repo: String(e.repo?.name || ""),
          message:
            e.type === "PushEvent"
              ? String(e.payload?.commits?.[0]?.message || `${e.payload?.size || 1} commit(s)`)
              : e.type === "PullRequestEvent"
                ? String(e.payload?.pull_request?.title || "Pull request")
                : String(e.payload?.ref || e.payload?.ref_type || "Created"),
          at: String(e.created_at || new Date().toISOString()),
        }));

      return {
        status: 200,
        body: {
          ok: true,
          refreshedAt: new Date().toISOString(),
          cloudRefreshed: Boolean(cloudRefresh.ok),
          githubUsername: username,
          recentCommits,
          calendarEventsCount: calEvents.length,
        },
      };
    }

    // ── Instagram Saved Reels JSON Drag-and-Drop Batch Importer ──
    case "ig_import_json_batch": {
      const rawItems = payload.items;
      if (!rawItems) {
        return { status: 400, body: { ok: false, error: "Field 'items' is required" } };
      }
      const parsed = parseInstagramExport(rawItems).slice(0, 25);
      const skipFs = Boolean(options.skipFirestore) || process.env.FABRIC_SKIP_FIRESTORE === "1";
      let processed = 0;
      let skippedDuplicates = 0;
      let failed = 0;
      const results: Array<{ url: string; title: string; quadrant: string; status: string }> = [];

      const seenBatch = new Set<string>();
      for (const item of parsed) {
        const cleanUrl = normalizeInstagramReelUrl(item.url);
        if (!cleanUrl) {
          failed++;
          continue;
        }
        if (seenBatch.has(cleanUrl)) {
          skippedDuplicates++;
          continue;
        }
        seenBatch.add(cleanUrl);

        try {
          const exists = skipFs ? false : await hasKnowledgeItemBySourceUrl(cleanUrl).catch(() => false);
          if (exists) {
            skippedDuplicates++;
            results.push({ url: cleanUrl, title: item.title || cleanUrl, quadrant: "Facts", status: "duplicate" });
            continue;
          }

          const card = buildFallbackReelCard({ ...item, url: cleanUrl });
          const knowledgeItem = {
            title: card.title,
            category: card.category,
            content: `${card.summary}\n\nSource: ${cleanUrl}`,
            actionableTakeaway: card.actionableTakeaway,
            tags: card.tags,
            sourceUrl: cleanUrl,
            author: card.author,
            quadrant: card.quadrant,
            timestamp: item.savedAt || new Date(),
            createdBy: userId,
          } as any;

          if (!skipFs) {
            await createKnowledgeItem(knowledgeItem);
            if (isNotionConfigured()) {
              await syncKnowledgeItemToNotion(knowledgeItem).catch(() => {});
            }
          }
          processed++;
          results.push({ url: cleanUrl, title: card.title, quadrant: card.quadrant, status: skipFs ? "dry_run" : "imported" });
        } catch {
          failed++;
          results.push({ url: cleanUrl, title: item.title || cleanUrl, quadrant: "Facts", status: "failed" });
        }
      }

      return {
        status: 200,
        body: {
          ok: true,
          processed,
          skippedDuplicates,
          failed,
          totalReceived: parsed.length,
          items: results,
        },
      };
    }

    // ── Embedded Calendar Block & Auto-Organizer ──
    case "calendar_add_block": {
      const title = String(payload.title || "").trim();
      if (!title) {
        return { status: 400, body: { ok: false, error: "Field 'title' is required" } };
      }
      const durationMinutes = Math.max(10, Math.min(480, Number(payload.durationMinutes || 60)));
      const startTime = payload.startTime ? new Date(String(payload.startTime)) : new Date();
      const category = (String(payload.category || "focus") as any) || "focus";
      const event = await defaultCalendarService.blockTime({
        title,
        description: typeof payload.description === "string" ? payload.description : "Created from Fabric HQ",
        startTime,
        durationMinutes,
        category,
      });
      return { status: 201, body: { ok: true, event } };
    }

    case "calendar_organize": {
      const dayStart = getIstDayStartMs();
      const dayEnd = dayStart + 86_400_000;
      const existing = await defaultCalendarService
        .fetchLiveEvents({ timeMin: new Date(dayStart), timeMax: new Date(dayEnd), limit: 40, fetcher })
        .catch(() => []);
      const busyRanges = existing
        .map((ev) => [Date.parse(ev.startTime), Date.parse(ev.endTime)] as [number, number])
        .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);

      const candidateSlots: Array<{ hourIst: number; minIst: number; mins: number; title: string; category: "focus" | "study" | "break" | "review" }> = [
        { hourIst: 9, minIst: 30, mins: 90, title: "Deep Focus Sprint (Morning)", category: "focus" },
        { hourIst: 11, minIst: 15, mins: 20, title: "Reset & Walk Break", category: "break" },
        { hourIst: 14, minIst: 0, mins: 60, title: "Study Deck Active Recall", category: "study" },
        { hourIst: 16, minIst: 30, mins: 60, title: "Builder Output Block", category: "focus" },
        { hourIst: 21, minIst: 30, mins: 20, title: "Evening 4F Reflection", category: "review" },
      ];

      const nowMs = Date.now();
      const dryRun = payload.dryRun === true;
      const planned: any[] = [];
      for (const slot of candidateSlots) {
        const sMs = dayStart + (slot.hourIst * 60 + slot.minIst) * 60_000;
        const eMs = sMs + slot.mins * 60_000;
        if (eMs <= nowMs) continue;
        const overlaps = busyRanges.some(([bs, be]) => sMs < be && eMs > bs);
        if (overlaps) continue;
        if (dryRun) {
          planned.push({
            title: slot.title,
            category: slot.category,
            startTime: new Date(sMs).toISOString(),
            endTime: new Date(eMs).toISOString(),
            durationMinutes: slot.mins,
          });
        } else {
          const ev = await defaultCalendarService.blockTime({
            title: slot.title,
            description: "Auto-organized balanced block from Fabric HQ",
            startTime: new Date(sMs),
            durationMinutes: slot.mins,
            category: slot.category,
          });
          planned.push(ev);
          busyRanges.push([sMs, eMs]);
        }
      }

      return {
        status: 200,
        body: {
          ok: true,
          dryRun,
          createdCount: dryRun ? 0 : planned.length,
          blocks: planned,
        },
      };
    }

    default:
      return { status: 400, body: { ok: false, error: `Unknown action: ${action}` } };
  }
}
