import { describe, expect, test } from "bun:test";
import handler from "../api/dashboard.js";
import {
  executeCockpitAction,
  getCockpitViewData,
  loadCockpitAsset,
} from "../src/web/cockpit-api.js";
import { mintCockpitSessionToken, SESSION_COOKIE_NAME } from "../src/web/cockpit-auth.js";
import { renderMissionControlHtml, renderSignInHtml } from "../src/web/cockpit-ui.js";

function createMockRes() {
  const headers: Record<string, string> = {};
  let body: any = "";
  return {
    statusCode: 200,
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    },
    end: (data: any = "") => {
      body = data;
    },
    getBody: () => body,
    getHeaders: () => headers,
  };
}

describe("Phase 4 — Fabric HQ 6-Workspace Console & Cozy Assets", () => {
  test("serves all 4 allowlisted Nano Banana studio assets and blocks traversal/unknown slugs", async () => {
    for (const slug of ["companion", "lounge-banner", "vault-emblem", "nightshift-moon"]) {
      const asset = loadCockpitAsset(slug);
      expect(asset.ok).toBe(true);
      expect((asset.bytes?.length || 0)).toBeGreaterThan(1000);
    }
    expect(loadCockpitAsset("../.env").ok).toBe(false);
    expect(loadCockpitAsset("unknown-slug").ok).toBe(false);

    const res = createMockRes();
    await handler({ method: "GET", url: "/api/dashboard?asset=companion", headers: { host: "fabric-hq.vercel.app" } } as any, res as any);
    expect(res.statusCode).toBe(200);
    expect(res.getHeaders()["cache-control"]).toContain("public, max-age=86400");
  });

  test("renders authenticated Sunday Studio 6-workspace HTML with valid JS and no secrets", async () => {
    const prev = process.env.FABRIC_API_SECRET;
    process.env.FABRIC_API_SECRET = "super-secret-do-not-leak";
    try {
      const { token } = mintCockpitSessionToken("1131646846", "passphrase");
      const res = createMockRes();
      await handler(
        {
          method: "GET",
          url: "/api/dashboard",
          headers: {
            host: "fabric-hq.vercel.app",
            cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
          },
        } as any,
        res as any
      );
      const html = String(res.getBody());
      expect(res.statusCode).toBe(200);
      expect(html).toContain("Instrument Serif");
      expect(html).toContain("Space Grotesk");
      expect(html).toContain("#0B1210");
      expect(html).toContain("#DCD8C9");
      expect(html).toContain('id="ws-overview"');
      expect(html).toContain('id="ws-twin"');
      expect(html).toContain('id="ws-knowledge"');
      expect(html).toContain('id="ws-memory"');
      expect(html).toContain('id="ws-ops"');
      expect(html).toContain('id="ws-settings"');
      expect(html).toContain('id="cmdPalette"');
      expect(html).not.toContain("super-secret-do-not-leak");
      expect(html).not.toContain("localStorage.getItem('fabric_api_secret')");

      // Validate inline JS syntax
      const scriptMatches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
      for (const m of scriptMatches) {
        const code = m[1].trim();
        if (!code) continue;
        expect(() => new Function(code)).not.toThrow();
      }
    } finally {
      if (prev === undefined) delete process.env.FABRIC_API_SECRET;
      else process.env.FABRIC_API_SECRET = prev;
    }
  });

  test("all 6 view aggregators return structured payloads with mocked Cloud Brain", async () => {
    const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
      const u = String(input);
      if (u.includes("/health")) return new Response(JSON.stringify({ ok: true, nightShiftMode: "pending" }), { status: 200 });
      if (u.includes("/logs/recent")) return new Response(JSON.stringify({ ok: true, logs: [{ kind: "ooda_noop", detail: "quiet", created_at: new Date().toISOString() }], sensors: [] }), { status: 200 });
      if (u.includes("/quests")) return new Response(JSON.stringify({ ok: true, quests: [], recentRuns: [] }), { status: 200 });
      if (u.includes("/quotas")) return new Response(JSON.stringify({ ok: true, aggregateBurnPct: 5, providers: [] }), { status: 200 });
      if (u.includes("/approvals")) return new Response(JSON.stringify({ ok: true, approvals: [] }), { status: 200 });
      if (u.includes("/skills")) return new Response(JSON.stringify({ ok: true, skills: [] }), { status: 200 });
      if (u.includes("/workspace/files")) return new Response(JSON.stringify({ ok: true, files: ["/constitution.md"] }), { status: 200 });
      if (u.includes("/graph/explore")) return new Response(JSON.stringify({ ok: true, nodes: [], edges: [] }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const opts = {
      cloudBaseUrl: "https://brain.example.workers.dev",
      apiSecret: "sec",
      skipFirestore: true,
      fetcher: mockFetch,
    };

    for (const view of ["overview", "twin", "knowledge", "memory", "ops", "settings"]) {
      const res = await getCockpitViewData(view, { q: "focus" }, opts);
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.view).toBe(view);
    }
  });

  test("executes live console actions (log_trade, voice_preview, workspace_read, dream_run)", async () => {
    const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
      const u = String(input);
      if (u.endsWith("/voice/speak")) {
        return new Response(new Uint8Array([9, 8, 7]), {
          status: 200,
          headers: { "Content-Type": "audio/mpeg", "X-Fabric-Voice-Provider": "deepgram-aura-1" },
        });
      }
      if (u.includes("/workspace/file?path=")) {
        return new Response(JSON.stringify({ ok: true, path: "/constitution.md", content: "# Hello" }), { status: 200 });
      }
      if (u.endsWith("/dream/run")) {
        return new Response(JSON.stringify({ ok: true, promotedCount: 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const opts = {
      cloudBaseUrl: "https://brain.example.workers.dev",
      apiSecret: "sec",
      skipFirestore: true,
      fetcher: mockFetch,
    };

    const tRes = await executeCockpitAction("log_trade", { text: "B1 F1 J15" }, opts);
    expect(tRes.status).toBe(200);
    expect(tRes.body.ok).toBe(true);

    const vRes = await executeCockpitAction("voice_preview", { text: "Hi" }, opts);
    expect(vRes.status).toBe(200);
    expect(vRes.body.provider).toBe("deepgram-aura-1");
    expect(Boolean(vRes.body.audioBase64)).toBe(true);

    const wRes = await executeCockpitAction("workspace_read", { path: "/constitution.md" }, opts);
    expect(wRes.status).toBe(200);
    expect(wRes.body.content).toBe("# Hello");

    const dRes = await executeCockpitAction("dream_run", {}, opts);
    expect(dRes.status).toBe(200);
    expect(dRes.body.ok).toBe(true);
  });

  test("includes Sunday Studio inline SVG favicon and apple-touch-icon in both shells", () => {
    const signInHtml = renderSignInHtml();
    const consoleHtml = renderMissionControlHtml();
    for (const html of [signInHtml, consoleHtml]) {
      expect(html).toContain('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,');
      expect(html).toContain('<link rel="apple-touch-icon" href="/icon-192.png"');
      expect(html).toContain("%230B1210");
      expect(html).toContain("%23EBC86E");
      expect(html).toContain("%235CE0B2");
    }
    expect(signInHtml).toContain("d.telegramSent === false");
  });
});
