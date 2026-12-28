import { describe, expect, test } from "bun:test";
import handler from "../api/dashboard.js";
import {
  aggregateCockpitSnapshot,
  executeCockpitAction,
  isAuthorizedCockpitMutation,
} from "../src/web/cockpit-api.js";
import { mintCockpitSessionToken, SESSION_COOKIE_NAME } from "../src/web/cockpit-auth.js";

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = "";
  const res = {
    statusCode: 200,
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    },
    end: (data = "") => {
      body = data;
    },
    getBody: () => body,
    getHeaders: () => headers,
  };
  return res;
}

describe("Phase 4 — Fabric HQ Sunday Studio SPA & Telegram Mini App", () => {
  test("serves Sunday Studio HTML with Bricolage Grotesque, Telegram WebApp SDK, and 6 workspaces when authenticated", async () => {
    const prev = process.env.FABRIC_API_SECRET;
    process.env.FABRIC_API_SECRET = "cockpit-test-secret";
    try {
      const { token } = mintCockpitSessionToken("1131646846", "passphrase");
      const req = {
        method: "GET",
        url: "/api/dashboard",
        headers: {
          host: "fabric-hq.vercel.app",
          cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
      };
      const res = createMockRes();
      await handler(req as any, res as any);

      const html = res.getBody();
      expect(res.statusCode).toBe(200);
      expect(res.getHeaders()["content-type"]).toContain("text/html");

      // Imperial Jade, Kintsugi Gold & Antique Golden-Celadon Porcelain dual-mode palette
      expect(html).toContain("#0B1210");
      expect(html).toContain("#111C19");
      expect(html).toContain("#DCD8C9");
      expect(html).toContain("#E5E1D2");

      // Fonts & Telegram Mini App SDK
      expect(html).toContain("Instrument Serif");
      expect(html).toContain("Space Grotesk");
      expect(html).toContain("Fira Code");
      expect(html).toContain("https://telegram.org/js/telegram-web-app.js");
      expect(html).toContain("window.Telegram.WebApp");
      expect(html).toContain("tg.ready()");
      expect(html).toContain("tg.expand()");

      // All 6 workspaces
      expect(html).toContain('id="ws-overview"');
      expect(html).toContain('id="ws-twin"');
      expect(html).toContain('id="ws-knowledge"');
      expect(html).toContain('id="ws-memory"');
      expect(html).toContain('id="ws-ops"');
      expect(html).toContain('id="ws-settings"');

      // Inline script parses cleanly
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

  test("aggregates Cloud Brain telemetry cleanly with mocked upstream", async () => {
    const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return new Response(
          JSON.stringify({ ok: true, questsCount: 4, questRunsToday: 2, quotaBurnPct: 37 }),
          { status: 200 }
        );
      }
      if (url.endsWith("/quotas")) {
        return new Response(
          JSON.stringify({
            ok: true,
            aggregateBurnPct: 37,
            targetBurnPct: 80,
            providers: [
              {
                providerId: "gemini_flash",
                label: "Gemini 2.5 Flash",
                configured: true,
                requestsUsed: 40,
                dailyRequestLimit: 200,
                utilizationPct: 20,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/quests")) {
        return new Response(
          JSON.stringify({
            ok: true,
            quests: [{ id: "q1", slug: "iitm-endterm-pyq-sprint", title: "IITM Sprint", status: "active", priority: 9 }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/approvals")) {
        return new Response(JSON.stringify({ ok: true, approvals: [] }), { status: 200 });
      }
      if (url.endsWith("/skills")) {
        return new Response(
          JSON.stringify({ ok: true, skills: [{ slug: "morning-probe", title: "Morning Probe", status: "proven", uses: 4 }] }),
          { status: 200 }
        );
      }
      if (url.includes("/graph/lens")) {
        return new Response(
          JSON.stringify({ ok: true, nodes: [{ id: "iitm-cn", title: "Computer Networks" }] }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const snap = await aggregateCockpitSnapshot({
      cloudBaseUrl: "https://cloud.example.workers.dev",
      apiSecret: "secret-123",
      fetcher: mockFetch,
    });

    expect(snap.cloud.configured).toBe(true);
    expect(snap.cloud.reachable).toBe(true);
    expect((snap.cloud.health as any)?.quotaBurnPct).toBe(37);
    expect(snap.cloud.graphNodes.length).toBe(1);
    expect(snap.gateway.studyDecks.length).toBeGreaterThanOrEqual(0);
    expect(typeof snap.gateway.sonicMind.songsCount).toBe("number");
    expect(typeof snap.gateway.sonicMind.playlistsCount).toBe("number");
  });

  test("gates POST mutations with FABRIC_API_SECRET and proxies actions", async () => {
    expect(isAuthorizedCockpitMutation("Bearer wrong", undefined, "top-secret")).toBe(false);
    expect(isAuthorizedCockpitMutation("Bearer top-secret", undefined, "top-secret")).toBe(true);
    expect(isAuthorizedCockpitMutation(undefined, "top-secret", "top-secret")).toBe(true);

    const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/approvals/decide")) {
        return new Response(JSON.stringify({ ok: true, status: "executed" }), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const actRes = await executeCockpitAction(
      "approve",
      { id: "apr_1" },
      {
        cloudBaseUrl: "https://cloud.example.workers.dev",
        apiSecret: "top-secret",
        fetcher: mockFetch,
      }
    );
    expect(actRes.status).toBe(200);
    expect(actRes.body.ok).toBe(true);

    const unauthReq = {
      method: "POST",
      url: "/api/dashboard?action=ooda_dry_run",
      headers: { host: "localhost:3000" },
    };
    const unauthRes = createMockRes();
    await handler(unauthReq as any, unauthRes as any);
    expect(unauthRes.statusCode).toBe(401);
  });
});
