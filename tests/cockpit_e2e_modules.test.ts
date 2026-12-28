import { describe, expect, test } from "bun:test";
import fs from "fs";
import path from "path";
import {
  DEFAULT_LOCAL_DB_TIMEOUT_MS,
  executeCockpitAction,
  getCockpitViewData,
} from "../src/web/cockpit-api.js";
import { renderMissionControlHtml } from "../src/web/cockpit-ui.js";
import { CONSOLE_CLIENT_JS } from "../src/web/ui-script.js";

function makeMockCloudFetch(captured: Array<{ url: string; method: string; body?: any }> = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    captured.push({ url, method, body });

    if (url.includes("/health")) {
      return new Response(
        JSON.stringify({ ok: true, nightShiftMode: "approve", voiceBriefingsEnabled: true }),
        { status: 200 }
      );
    }
    if (url.includes("/quests/artifact")) {
      return new Response(JSON.stringify({ ok: true, content: "# Quest Artifact" }), { status: 200 });
    }
    if (url.includes("/quests/run")) {
      return new Response(JSON.stringify({ ok: true, ran: true }), { status: 200 });
    }
    if (url.includes("/quests")) {
      if (method === "POST") {
        return new Response(JSON.stringify({ ok: true, quest: body }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          quests: [
            {
              id: "q1",
              slug: "test-quest",
              title: "Test Quest",
              kind: "deep_research",
              goal: "Verify controls",
              priority: 8,
              status: "queued",
            },
          ],
          recentRuns: [],
        }),
        { status: 200 }
      );
    }
    if (url.includes("/quotas")) {
      return new Response(JSON.stringify({ ok: true, aggregateBurnPct: 12, providers: [] }), { status: 200 });
    }
    if (url.includes("/approvals")) {
      return new Response(JSON.stringify({ ok: true, approvals: [] }), { status: 200 });
    }
    if (url.includes("/skills")) {
      return new Response(JSON.stringify({ ok: true, skills: [] }), { status: 200 });
    }
    if (url.includes("/workspace/files")) {
      return new Response(JSON.stringify({ ok: true, files: ["/constitution.md"] }), { status: 200 });
    }
    if (url.includes("/workspace/file")) {
      if (method === "POST") return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response(JSON.stringify({ ok: true, path: "/constitution.md", content: "# Constitution" }), {
        status: 200,
      });
    }
    if (url.includes("/logs/recent")) {
      return new Response(JSON.stringify({ ok: true, logs: [], sensors: [] }), { status: 200 });
    }
    if (url.includes("/graph/explore")) {
      return new Response(JSON.stringify({ ok: true, nodes: [], edges: [] }), { status: 200 });
    }
    if (url.includes("/twin/night-shift")) {
      return new Response(JSON.stringify({ ok: true, mode: body?.action || "approve" }), { status: 200 });
    }
    if (url.includes("/dream/run")) {
      return new Response(JSON.stringify({ ok: true, dreamed: true }), { status: 200 });
    }
    if (url.includes("/ooda/tick")) {
      return new Response(JSON.stringify({ ok: true, action: "noop" }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
}

describe("Fabric HQ — E2E Module Tests (Knowledge, Twin, Memory, Ops)", () => {
  test("Local DB / Firestore timeout is >= 8000ms so Vercel cold starts do not silently return []", () => {
    expect(DEFAULT_LOCAL_DB_TIMEOUT_MS).toBeGreaterThanOrEqual(8000);
  });

  test("Knowledge Vault API returns items, total, diagnostics, and biTemporalGraph", async () => {
    const res = await getCockpitViewData(
      "knowledge",
      { q: "focus", limit: "20" },
      {
        cloudBaseUrl: "https://brain.example.workers.dev",
        apiSecret: "sec",
        skipFirestore: true,
        fetcher: makeMockCloudFetch(),
      }
    );
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.total).toBe("number");
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.biTemporalGraph).toBeDefined();
    expect(Array.isArray(res.body.errors)).toBe(true);
    const first = (res.body.items as any[])[0];
    if (first) {
      expect(first).toHaveProperty("title");
      expect(first).toHaveProperty("takeaway");
      expect(first).toHaveProperty("quadrant");
      expect(first).toHaveProperty("notionUrl");
      expect(first).toHaveProperty("sourceUrl");
      expect(first).toHaveProperty("telegramUrl");
    }
  });

  test("Knowledge Vault UI toggles btn-peri & aria-pressed and renders clear empty graph state", () => {
    const html = renderMissionControlHtml();
    expect(html).toContain('id="btnKbModeCards"');
    expect(html).toContain('id="btnKbModeGraph"');
    expect(html).toContain('id="kbCardsPane"');
    expect(html).toContain('id="kbGraphPane"');
    expect(html).toContain('id="kbResultCount"');

    // Client JS must toggle active class + aria-pressed on both buttons
    expect(CONSOLE_CLIENT_JS).toContain("aria-pressed");
    expect(CONSOLE_CLIENT_JS).toContain("classList.toggle('btn-peri'");
    expect(CONSOLE_CLIENT_JS).toContain("No bi-temporal graph nodes");
  });

  test("Digital Twin exposes interactive Night Shift, OODA, Voice, Quest Pause/Archive/Priority controls", async () => {
    const html = renderMissionControlHtml();
    expect(html).toContain('id="twinNightModeBadge"');
    expect(html).toContain('data-ns="approve"');
    expect(html).toContain('data-ns="swap"');
    expect(html).toContain('data-ns="rest"');
    expect(html).toContain('data-act="ooda_dry_run"');
    expect(html).toContain('id="btnTwinToggleVoice"');
    expect(CONSOLE_CLIENT_JS).toContain("data-qstatus=");
    expect(CONSOLE_CLIENT_JS).toContain("data-qprio=");

    const captured: Array<{ url: string; method: string; body?: any }> = [];
    const opts = {
      cloudBaseUrl: "https://brain.example.workers.dev",
      apiSecret: "sec",
      skipFirestore: true,
      fetcher: makeMockCloudFetch(captured),
    };

    const nsRes = await executeCockpitAction("twin_night_shift", { action: "approve" }, opts);
    expect(nsRes.status).toBe(200);
    expect(nsRes.body.ok).toBe(true);

    const qPause = await executeCockpitAction("quest_update", { slug: "test-quest", status: "paused" }, opts);
    expect(qPause.status).toBe(200);
    expect(qPause.body.ok).toBe(true);

    const qDel = await executeCockpitAction("quest_delete", { slug: "test-quest" }, opts);
    expect(qDel.status).toBe(200);
    expect(qDel.body.ok).toBe(true);

    const ooda = await executeCockpitAction("ooda_dry_run", {}, opts);
    expect(ooda.status).toBe(200);
    expect(ooda.body.ok).toBe(true);

    const dream = await executeCockpitAction("dream_run", { dryRun: true }, opts);
    expect(dream.status).toBe(200);
    expect(dream.body.ok).toBe(true);

    const wr = await executeCockpitAction("workspace_read", { path: "/constitution.md" }, opts);
    expect(wr.status).toBe(200);
    expect(wr.body.ok).toBe(true);

    const ww = await executeCockpitAction(
      "workspace_write",
      { path: "/constitution.md", content: "# Updated" },
      opts
    );
    expect(ww.status).toBe(200);
    expect(ww.body.ok).toBe(true);
  });

  test("Memory & Journey view returns records, studyDecks, dailyBetLog, and errors array", async () => {
    const res = await getCockpitViewData(
      "memory",
      {},
      {
        cloudBaseUrl: "https://brain.example.workers.dev",
        apiSecret: "sec",
        skipFirestore: true,
        fetcher: makeMockCloudFetch(),
      }
    );
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.records)).toBe(true);
    expect(Array.isArray(res.body.studyDecks)).toBe(true);
    expect("dailyBetLog" in res.body).toBe(true);
    expect(Array.isArray(res.body.errors)).toBe(true);

    // Round-trip memory write + delete on a temporary file check (restore data/memory/records.json)
    const memFile = path.resolve(process.cwd(), "data/memory/records.json");
    const backup = fs.existsSync(memFile) ? fs.readFileSync(memFile, "utf-8") : null;
    try {
      const w = await executeCockpitAction(
        "memory_write",
        {
          domain: "research",
          key: "tdd_temp_key",
          title: "TDD Temp",
          content: "Temporary test memory",
        },
        { skipFirestore: true }
      );
      expect(w.status).toBe(200);
      expect(w.body.ok).toBe(true);

      const del = await executeCockpitAction(
        "memory_delete",
        {
          domain: "research",
          key: "tdd_temp_key",
        },
        { skipFirestore: true }
      );
      expect(del.status).toBe(200);
      expect(del.body.ok).toBe(true);
    } finally {
      if (backup !== null) fs.writeFileSync(memFile, backup, "utf-8");
    }
  });

  test("Ops & Logs view exposes qstash diagnostics and cronLoadError field (never silently hides errors)", async () => {
    const res = await getCockpitViewData(
      "ops",
      {},
      {
        cloudBaseUrl: "https://brain.example.workers.dev",
        apiSecret: "sec",
        skipFirestore: true,
        fetcher: makeMockCloudFetch(),
      }
    );
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.crons)).toBe(true);
    expect(typeof res.body.qstashConfigured).toBe("boolean");
    expect(typeof res.body.qstashCallbackUrl).toBe("string");
    expect(typeof res.body.qstashDomainWarning).toBe("boolean");
    expect("cronLoadError" in res.body).toBe(true);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });
});
