import { describe, expect, test } from "bun:test";
import { runDeployVerification } from "../scripts/verify_deploy.js";

const VALID_SPA_HTML = `
<!DOCTYPE html>
<html>
<head>
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk" rel="stylesheet" />
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>:root { --bg: #120E0B; font-family: "Space Grotesk", sans-serif; }</style>
</head>
<body>
  <section id="panelCortex"></section>
  <section id="panelQuests"></section>
  <section id="panelApprovals"></section>
  <section id="panelGraphSkills"></section>
  <section id="panelGateway"></section>
  <section id="panelSonicMind"></section>
</body>
</html>
`;

function createMockFetcher(overrides: Partial<Record<string, () => Response>> = {}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    for (const [pattern, handler] of Object.entries(overrides)) {
      if (url.includes(pattern) && handler) return handler();
    }
    if (url.endsWith("/health") && url.includes("fabric.vercel.app")) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.endsWith("/dashboard")) {
      return new Response(VALID_SPA_HTML, {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    }
    if (url.endsWith("/api/music/sync")) {
      return new Response(
        JSON.stringify({ status: "success", songs: [], playlists: [] }),
        { status: 200 }
      );
    }
    if (url.includes("/api/dashboard?format=json")) {
      return new Response(
        JSON.stringify({
          cloud: { health: { ok: true }, quotas: { providers: [] }, quests: { quests: [] } },
        }),
        { status: 200 }
      );
    }
    if (url.includes("cloud.example") && url.endsWith("/health")) {
      return new Response(JSON.stringify({ ok: true, questsCount: 4 }), { status: 200 });
    }
    if (url.includes("cloud.example") && url.endsWith("/quotas")) {
      return new Response(
        JSON.stringify({ ok: true, configuredProviders: 5, aggregateBurnPct: 2 }),
        { status: 200 }
      );
    }
    if (url.includes("/ooda/tick?dryRun=true")) {
      return new Response(
        JSON.stringify({
          ok: true,
          decision: { action: "noop" },
          watchdog: { called: true, ok: true, status: 200 },
        }),
        { status: 200 }
      );
    }
    if (url.includes("/quests/run?dryRun=true")) {
      return new Response(
        JSON.stringify({ ok: true, providerId: "gemini_flash", quest: { slug: "iitm-sprint" } }),
        { status: 200 }
      );
    }
    if (url.endsWith("/api/mcp")) {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: "verify-mcp-resources",
          result: {
            resources: [
              { uri: "ui://fabric/cockpit", mimeType: "text/html;profile=mcp-app" },
              { uri: "ui://fabric/quests", mimeType: "text/html;profile=mcp-app" },
              { uri: "ui://fabric/knowledge", mimeType: "text/html;profile=mcp-app" },
            ],
          },
        }),
        { status: 200 }
      );
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

describe("scripts/verify_deploy.ts", () => {
  test("passes all 8 live checks on healthy full deployment", async () => {
    const report = await runDeployVerification({
      vercelUrl: "https://fabric.vercel.app",
      cloudBrainUrl: "https://cloud.example.workers.dev",
      apiSecret: "test-secret",
      fetcher: createMockFetcher(),
    });

    expect(report.ok).toBe(true);
    expect(report.passed).toBe(8);
    expect(report.failed).toBe(0);
    expect(report.skipped).toBe(0);
  });

  test("detects stale SPA build missing Mission Control markers", async () => {
    const report = await runDeployVerification({
      vercelUrl: "https://fabric.vercel.app",
      cloudBrainUrl: "https://cloud.example.workers.dev",
      apiSecret: "test-secret",
      fetcher: createMockFetcher({
        "/dashboard": () => new Response("<html><body>legacy switchTab()</body></html>", { status: 200 }),
      }),
    });

    expect(report.ok).toBe(false);
    const spa = report.checks.find((c) => c.name === "Vercel Mission Control SPA");
    expect(spa?.ok).toBe(false);
    expect(spa?.detail).toContain("SPA marker check failed");
  });

  test("detects watchdog 401 parity failure", async () => {
    const report = await runDeployVerification({
      vercelUrl: "https://fabric.vercel.app",
      cloudBrainUrl: "https://cloud.example.workers.dev",
      apiSecret: "test-secret",
      fetcher: createMockFetcher({
        "/ooda/tick": () =>
          new Response(
            JSON.stringify({
              ok: true,
              decision: { action: "noop" },
              watchdog: { called: true, ok: false, status: 401 },
            }),
            { status: 200 }
          ),
      }),
    });

    expect(report.ok).toBe(false);
    const ooda = report.checks.find((c) => c.name === "Cloud Brain OODA + Watchdog Parity");
    expect(ooda?.ok).toBe(false);
    expect(ooda?.status).toBe(401);
  });

  test("gracefully skips authenticated checks when secret is absent", async () => {
    const report = await runDeployVerification({
      vercelUrl: "https://fabric.vercel.app",
      fetcher: createMockFetcher(),
    });

    expect(report.ok).toBe(true);
    expect(report.passed).toBe(3);
    expect(report.skipped).toBe(5);
    expect(report.failed).toBe(0);
  });
});
