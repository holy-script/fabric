#!/usr/bin/env bun
/**
 * Fabric OS — Automated Post-Deploy Live Verification Runner
 *
 * Verifies both the Vercel Gateway (Mission Control SPA, Health, FabricPipe Sync)
 * and Cloudflare Cloud Brain (Health, Quotas, OODA + Watchdog Parity, Quest Dry-Run).
 *
 * Security: NEVER prints, logs, or includes secret values in output.
 */

export interface VerifyCheckResult {
  name: string;
  ok: boolean;
  status?: number;
  detail: string;
  durationMs: number;
  skipped?: boolean;
}

export interface VerifyDeployConfig {
  vercelUrl: string;
  cloudBrainUrl?: string;
  apiSecret?: string;
  publicOnly?: boolean;
  waitReady?: boolean;
  waitTimeoutMs?: number;
  requestTimeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface VerifyDeployReport {
  ok: boolean;
  generatedAt: string;
  vercelUrl: string;
  cloudBrainConfigured: boolean;
  publicOnly: boolean;
  passed: number;
  failed: number;
  skipped: number;
  checks: VerifyCheckResult[];
}

function normalizeUrl(raw?: string): string {
  return (raw ?? "").trim().replace(/\/+$/, "");
}

function loadDotEnvIfPresent(): void {
  try {
    const fs = require("node:fs") as typeof import("node:fs");
    const path = require("node:path") as typeof import("node:path");
    const envPath = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Non-fatal in environments without fs access
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetcher: typeof fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runCheck(
  name: string,
  fn: () => Promise<{ ok: boolean; status?: number; detail: string }>
): Promise<VerifyCheckResult> {
  const start = Date.now();
  try {
    const res = await fn();
    return {
      name,
      ok: res.ok,
      status: res.status,
      detail: res.detail,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      name,
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
    };
  }
}

function hasMissionControlMarkers(html: string): { ok: boolean; missing: string[] } {
  const required = [
    "Space Grotesk",
    "#120E0B",
    "telegram-web-app.js",
    'id="panelCortex"',
    'id="panelQuests"',
    'id="panelApprovals"',
    'id="panelGraphSkills"',
    'id="panelGateway"',
    'id="panelSonicMind"',
  ];
  const forbidden = ["switchTab(", "legacy-monolith-cockpit"];
  const missing: string[] = [];
  for (const token of required) {
    if (!html.includes(token)) missing.push(`missing:${token}`);
  }
  for (const token of forbidden) {
    if (html.includes(token)) missing.push(`legacy:${token}`);
  }
  return { ok: missing.length === 0, missing };
}

async function waitForDashboardReady(
  vercelUrl: string,
  timeoutMs: number,
  requestTimeoutMs: number,
  fetcher: typeof fetch
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetchWithTimeout(
        `${vercelUrl}/dashboard`,
        { method: "GET", headers: { "Cache-Control": "no-cache" } },
        requestTimeoutMs,
        fetcher
      );
      if (resp.ok) {
        const html = await resp.text();
        if (hasMissionControlMarkers(html).ok) return;
      }
    } catch {
      // keep polling until deadline
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

export async function runDeployVerification(
  config: VerifyDeployConfig
): Promise<VerifyDeployReport> {
  const vercelUrl = normalizeUrl(config.vercelUrl);
  const cloudBrainUrl = normalizeUrl(config.cloudBrainUrl);
  const apiSecret = (config.apiSecret ?? "").trim();
  const publicOnly = Boolean(config.publicOnly);
  const timeoutMs = config.requestTimeoutMs ?? 12_000;
  const fetcher = config.fetcher ?? globalThis.fetch;

  const authHeaders: Record<string, string> = apiSecret
    ? { Authorization: `Bearer ${apiSecret}` }
    : {};

  if (config.waitReady && vercelUrl) {
    await waitForDashboardReady(
      vercelUrl,
      config.waitTimeoutMs ?? 90_000,
      timeoutMs,
      fetcher
    );
  }

  const checks: VerifyCheckResult[] = [];

  // 1. Vercel Public Health
  checks.push(
    await runCheck("Vercel Public Health", async () => {
      const resp = await fetchWithTimeout(
        `${vercelUrl}/health`,
        { method: "GET" },
        timeoutMs,
        fetcher
      );
      if (!resp.ok) {
        return { ok: false, status: resp.status, detail: `HTTP ${resp.status}` };
      }
      return { ok: true, status: resp.status, detail: "200 OK" };
    })
  );

  // 2. Vercel Mission Control SPA
  checks.push(
    await runCheck("Vercel Mission Control SPA", async () => {
      const resp = await fetchWithTimeout(
        `${vercelUrl}/dashboard`,
        { method: "GET", headers: { "Cache-Control": "no-cache" } },
        timeoutMs,
        fetcher
      );
      const html = await resp.text();
      if (!resp.ok) {
        return { ok: false, status: resp.status, detail: `HTTP ${resp.status}` };
      }
      const markerCheck = hasMissionControlMarkers(html);
      if (!markerCheck.ok) {
        return {
          ok: false,
          status: resp.status,
          detail: `SPA marker check failed: ${markerCheck.missing.join(", ")}`,
        };
      }
      return {
        ok: true,
        status: resp.status,
        detail: "Space Grotesk + Bento + Telegram Mini App verified",
      };
    })
  );

  // 7 (public-safe). FabricPipe Sync Endpoint Health
  checks.push(
    await runCheck("FabricPipe Sync Endpoint", async () => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...authHeaders,
      };
      const resp = await fetchWithTimeout(
        `${vercelUrl}/api/music/sync`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            deviceId: "deploy-verifier",
            clientVersion: 1,
            lastSyncTimestamp: 0,
            mutations: [],
          }),
        },
        timeoutMs,
        fetcher
      );
      const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
      if (!resp.ok || data?.status !== "success") {
        return {
          ok: false,
          status: resp.status,
          detail: `HTTP ${resp.status} status=${String(data?.status ?? "missing")}`,
        };
      }
      return {
        ok: true,
        status: resp.status,
        detail: `songs=${data.songs?.length ?? 0}, playlists=${data.playlists?.length ?? 0}`,
      };
    })
  );

  const canRunAuthed = !publicOnly && Boolean(cloudBrainUrl) && Boolean(apiSecret);

  if (!canRunAuthed) {
    const skipReason = publicOnly
      ? "Skipped (--public-only)"
      : "Skipped (missing FABRIC_CLOUD_BRAIN_URL or FABRIC_API_SECRET)";
    for (const name of [
      "Vercel Cockpit JSON Aggregation",
      "Cloud Brain Health & Quotas",
      "Cloud Brain OODA + Watchdog Parity",
      "Cloud Brain Quest Dry-Run",
      "MCP Apps (ui://) Resources",
    ]) {
      checks.push({
        name,
        ok: true,
        skipped: true,
        detail: skipReason,
        durationMs: 0,
      });
    }
  } else {
    // 3. Vercel Cockpit JSON Aggregation
    checks.push(
      await runCheck("Vercel Cockpit JSON Aggregation", async () => {
        const resp = await fetchWithTimeout(
          `${vercelUrl}/api/dashboard?format=json`,
          { method: "GET", headers: authHeaders },
          timeoutMs,
          fetcher
        );
        const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
        if (!resp.ok || !data) {
          return { ok: false, status: resp.status, detail: `HTTP ${resp.status}` };
        }
        const healthOk = data?.cloud?.health?.ok === true || data?.cloudBrain?.health?.ok === true;
        const hasQuotas = Boolean(data?.cloud?.quotas || data?.quotas);
        const hasQuests = Boolean(data?.cloud?.quests || data?.quests);
        if (!healthOk || !hasQuotas || !hasQuests) {
          return {
            ok: false,
            status: resp.status,
            detail: `Incomplete snapshot (healthOk=${healthOk}, quotas=${hasQuotas}, quests=${hasQuests})`,
          };
        }
        return {
          ok: true,
          status: resp.status,
          detail: "cloud.health.ok=true, quotas & quests populated",
        };
      })
    );

    // 4. Cloud Brain Health & Quotas
    checks.push(
      await runCheck("Cloud Brain Health & Quotas", async () => {
        const [hResp, qResp] = await Promise.all([
          fetchWithTimeout(`${cloudBrainUrl}/health`, { method: "GET", headers: authHeaders }, timeoutMs, fetcher),
          fetchWithTimeout(`${cloudBrainUrl}/quotas`, { method: "GET", headers: authHeaders }, timeoutMs, fetcher),
        ]);
        const hData = (await hResp.json().catch(() => null)) as Record<string, any> | null;
        const qData = (await qResp.json().catch(() => null)) as Record<string, any> | null;
        if (!hResp.ok || !qResp.ok) {
          return {
            ok: false,
            status: !hResp.ok ? hResp.status : qResp.status,
            detail: `health=${hResp.status}, quotas=${qResp.status}`,
          };
        }
        const questsCount = Number(hData?.questsCount ?? 0);
        const configuredProviders = Number(qData?.configuredProviders ?? 0);
        if (questsCount < 4 || configuredProviders < 2) {
          return {
            ok: false,
            status: 200,
            detail: `Expected questsCount>=4 & configuredProviders>=2, got quests=${questsCount}, providers=${configuredProviders}`,
          };
        }
        return {
          ok: true,
          status: 200,
          detail: `quests=${questsCount}, providers=${configuredProviders}, burn=${qData?.aggregateBurnPct ?? 0}%`,
        };
      })
    );

    // 5. Cloud Brain OODA + Watchdog Parity
    checks.push(
      await runCheck("Cloud Brain OODA + Watchdog Parity", async () => {
        const resp = await fetchWithTimeout(
          `${cloudBrainUrl}/ooda/tick?dryRun=true`,
          { method: "POST", headers: authHeaders },
          timeoutMs,
          fetcher
        );
        const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
        if (!resp.ok || data?.ok !== true) {
          return { ok: false, status: resp.status, detail: `OODA HTTP ${resp.status}` };
        }
        const wd = data?.watchdog;
        if (!wd || wd.ok !== true || wd.status !== 200) {
          return {
            ok: false,
            status: wd?.status ?? resp.status,
            detail: `Watchdog failed: called=${String(wd?.called)}, ok=${String(wd?.ok)}, status=${String(wd?.status)}`,
          };
        }
        return {
          ok: true,
          status: 200,
          detail: `action=${data.decision?.action ?? "noop"}, watchdog=200 OK`,
        };
      })
    );

    // 6. Cloud Brain Quest Dry-Run
    checks.push(
      await runCheck("Cloud Brain Quest Dry-Run", async () => {
        const resp = await fetchWithTimeout(
          `${cloudBrainUrl}/quests/run?dryRun=true`,
          { method: "POST", headers: authHeaders },
          timeoutMs,
          fetcher
        );
        const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
        if (!resp.ok || data?.ok !== true) {
          return { ok: false, status: resp.status, detail: `HTTP ${resp.status}` };
        }
        return {
          ok: true,
          status: resp.status,
          detail: `provider=${data.providerId ?? "none"}, quest=${data.quest?.slug ?? "none"}`,
        };
      })
    );

    // 8. MCP Apps (ui://) Resources Live Check
    checks.push(
      await runCheck("MCP Apps (ui://) Resources", async () => {
        const resp = await fetchWithTimeout(
          `${vercelUrl}/api/mcp`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              ...authHeaders,
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: "verify-mcp-resources",
              method: "resources/list",
              params: {},
            }),
          },
          timeoutMs,
          fetcher
        );
        const data = (await resp.json().catch(() => null)) as Record<string, any> | null;
        if (!resp.ok || !Array.isArray(data?.result?.resources)) {
          return {
            ok: false,
            status: resp.status,
            detail: `HTTP ${resp.status} missing result.resources`,
          };
        }
        const uris = new Set(data.result.resources.map((r: any) => String(r?.uri || "")));
        const required = [
          "ui://fabric/cockpit",
          "ui://fabric/quests",
          "ui://fabric/knowledge",
        ];
        const missing = required.filter((u) => !uris.has(u));
        if (missing.length > 0) {
          return {
            ok: false,
            status: resp.status,
            detail: `Missing MCP App resource(s): ${missing.join(", ")}`,
          };
        }
        return {
          ok: true,
          status: resp.status,
          detail: `3/3 ui://fabric/* MCP App resources live`,
        };
      })
    );
  }

  const failed = checks.filter((c) => !c.ok).length;
  const skipped = checks.filter((c) => c.skipped).length;
  const passed = checks.filter((c) => c.ok && !c.skipped).length;

  return {
    ok: failed === 0,
    generatedAt: new Date().toISOString(),
    vercelUrl,
    cloudBrainConfigured: Boolean(cloudBrainUrl),
    publicOnly,
    passed,
    failed,
    skipped,
    checks,
  };
}

function printTable(report: VerifyDeployReport): void {
  console.log(`\nFabric OS Post-Deploy Verification — ${report.vercelUrl}`);
  console.log(`Mode: ${report.publicOnly ? "public-only" : "full"} | Generated: ${report.generatedAt}\n`);
  for (const c of report.checks) {
    const icon = c.skipped ? "SKIP" : c.ok ? "PASS" : "FAIL";
    const statusStr = c.status ? ` [${c.status}]` : "";
    console.log(`  [${icon}] ${c.name}${statusStr} (${c.durationMs}ms) — ${c.detail}`);
  }
  console.log(
    `\nSummary: ${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped\n`
  );
}

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const args = new Set(process.argv.slice(2));
  const jsonMode = args.has("--json");
  const publicOnly = args.has("--public-only");
  const waitReady = args.has("--wait-ready");

  const vercelUrl =
    process.env.FABRIC_VERCEL_URL || "https://fabric-one-sage.vercel.app";
  const cloudBrainUrl = process.env.FABRIC_CLOUD_BRAIN_URL || "";
  const apiSecret = process.env.FABRIC_API_SECRET || "";

  const report = await runDeployVerification({
    vercelUrl,
    cloudBrainUrl,
    apiSecret,
    publicOnly,
    waitReady,
  });

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTable(report);
  }

  process.exit(report.ok ? 0 : 1);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("Verification runner fatal error:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
