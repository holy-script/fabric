import { describe, expect, test } from "bun:test";
import fs from "fs";
import path from "path";
import {
  parseInstagramExport,
  normalizeInstagramReelUrl,
  buildFallbackReelCard,
} from "../src/integrations/instagram/json-import.js";
import {
  queryNotionKnowledgeDatabase,
  fetchNotionPageMarkdown,
} from "../src/notion/client.js";
import {
  getIstDayStartMs,
  summarizeTrades,
  executeCockpitAction,
} from "../src/web/cockpit-api.js";
import { renderMissionControlHtml } from "../src/web/cockpit-ui.js";
import { syncQStashWakeup } from "../src/services/crons/qstash.js";
import { CONSOLE_CLIENT_JS } from "../src/web/ui-script.js";

describe("Fabric HQ Upgrades — Unit & Integration Tests", () => {
  test("CONSOLE_CLIENT_JS parses cleanly as valid JavaScript", () => {
    expect(() => new Function(CONSOLE_CLIENT_JS)).not.toThrow();
  });

  test("IST day boundary resets at 00:00 Asia/Kolkata (18:30 UTC previous day)", () => {
    // 2026-12-28T01:00:00Z = 2026-12-28T06:30:00 IST
    const morningIstMs = Date.parse("2026-12-28T01:00:00Z");
    const dayStart = getIstDayStartMs(morningIstMs);
    expect(new Date(dayStart).toISOString()).toBe("2026-12-27T18:30:00.000Z");

    // A trade at 2026-12-27T20:00:00Z = 2026-12-28T01:30:00 IST MUST count as TODAY in IST
    const summary = summarizeTrades(
      [
        { timestamp: "2026-12-27T20:00:00Z", focusActualHours: 1.5, energyDelta: 2, factsYield: "Shipped" },
        { timestamp: "2026-12-27T17:00:00Z", focusActualHours: 2.0, energyDelta: 1 },
      ],
      morningIstMs
    );
    expect(summary.today.focusHours).toBe(1.5);
    expect(summary.today.tradesCount).toBe(1);
    expect(summary.week.focusHours).toBe(3.5);
  });

  test("Instagram JSON export parser handles modern label_values, legacy saved_saved_media, and flat arrays", () => {
    expect(normalizeInstagramReelUrl("https://instagram.com/reel/ABC123/?igsh=xyz")).toBe(
      "https://www.instagram.com/reel/ABC123/"
    );

    const modern = [
      {
        timestamp: 1735300000,
        label_values: [
          { label: "URL", href: "https://www.instagram.com/reel/MOD1/?utm=1" },
          { label: "Caption", value: "Deep #focus sprint tips for builders" },
          { title: "Owner", dict: [{ dict: [{ label: "Username", value: "kyoto_lab" }] }] },
        ],
      },
    ];
    const parsedModern = parseInstagramExport(modern);
    expect(parsedModern.length).toBe(1);
    expect(parsedModern[0].url).toBe("https://www.instagram.com/reel/MOD1/");
    expect(parsedModern[0].author).toBe("kyoto_lab");
    const card = buildFallbackReelCard(parsedModern[0]);
    expect(card.quadrant).toBe("Focus");
    expect(card.tags).toContain("focus");

    const legacy = {
      saved_saved_media: [
        {
          title: "legacy_creator",
          string_map_data: {
            URL: { href: "https://www.instagram.com/p/LEG1/" },
            "Saved on": { timestamp: 1735200000 },
          },
        },
      ],
    };
    const parsedLegacy = parseInstagramExport(legacy);
    expect(parsedLegacy.length).toBe(1);
    expect(parsedLegacy[0].url).toBe("https://www.instagram.com/p/LEG1/");
  });

  test("Notion SDK helpers degrade gracefully when Notion env vars are unset", async () => {
    const oldKey = process.env.NOTION_API_KEY;
    const oldDb = process.env.NOTION_DATABASE_ID;
    delete process.env.NOTION_API_KEY;
    delete process.env.NOTION_DATABASE_ID;
    try {
      const qRes = await queryNotionKnowledgeDatabase({ query: "focus" });
      expect(qRes.items).toEqual([]);
      expect(qRes.hasMore).toBe(false);

      const pRes = await fetchNotionPageMarkdown("https://www.notion.so/test-0123456789abcdef0123456789abcdef");
      expect(pRes.ok).toBe(false);
    } finally {
      if (oldKey !== undefined) process.env.NOTION_API_KEY = oldKey;
      if (oldDb !== undefined) process.env.NOTION_DATABASE_ID = oldDb;
    }
  });

  test("executeCockpitAction supports study_deck_load, ig_import_json_batch dedupe, and calendar_organize dryRun", async () => {
    const deckRes = await executeCockpitAction("study_deck_load", { deckId: "cn" }, { skipFirestore: true });
    expect(deckRes.status).toBe(200);
    expect(deckRes.body.ok).toBe(true);
    expect((deckRes.body.bank as any).total).toBeGreaterThan(0);

    const igRes = await executeCockpitAction(
      "ig_import_json_batch",
      {
        items: [
          { url: "https://www.instagram.com/reel/DUP1/", caption: "First #focus" },
          { url: "https://www.instagram.com/reel/DUP1/?igsh=2", caption: "Duplicate" },
          { url: "https://www.instagram.com/reel/NEW2/", caption: "Money #startup leverage" },
        ],
      },
      { skipFirestore: true }
    );
    expect(igRes.status).toBe(200);
    expect(igRes.body.ok).toBe(true);
    expect(igRes.body.processed).toBe(2);

    const calRes = await executeCockpitAction(
      "calendar_organize",
      { dryRun: true },
      { skipFirestore: true }
    );
    expect(calRes.status).toBe(200);
    expect(calRes.body.ok).toBe(true);
    expect(Array.isArray(calRes.body.blocks)).toBe(true);
  });

  test("vercel.json sets functions['api/*.ts'].maxDuration = 60", () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf-8");
    const cfg = JSON.parse(raw);
    expect(cfg.functions?.["api/*.ts"]?.maxDuration).toBe(60);
  });

  test("syncQStashWakeup aborts cleanly on hung fetch timeout and returns error", async () => {
    const hungFetch = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        if (init?.signal) {
          init.signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }
      });
    const tmpMeta = path.resolve("/tmp", `qstash_timeout_test_${Date.now()}.json`);
    const res = await syncQStashWakeup(new Date(Date.now() + 60_000).toISOString(), {
      skipFirestore: true,
      metaFilePath: tmpMeta,
      requestTimeoutMs: 60,
      configOverride: {
        token: "test_token",
        url: "https://qstash.example.test",
        callbackUrl: "https://fabric-hq.vercel.app/api/cron?job=dispatch",
      },
      fetcher: hungFetch as typeof fetch,
    });
    expect(res.action).toBe("error");
    expect(String(res.error || "")).toMatch(/timed out|aborted/i);
    if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta);
  });

  test("renderMissionControlHtml includes marked, mermaid, katex, Field Manual, /docs, Hermes explainer, and decluttered Ops IG card", () => {
    const html = renderMissionControlHtml();
    expect(html).toContain("marked@12.0.2/marked.min.js");
    expect(html).toContain("mermaid@10.9.1/dist/mermaid.min.js");
    expect(html).toContain("katex@0.16.10/dist/katex.min.css");
    expect(html).toContain("katex@0.16.10/dist/katex.min.js");
    expect(html).toContain("katex@0.16.10/dist/contrib/auto-render.min.js");
    expect(html).toContain('id="btnFieldManual"');
    expect(html).toContain('href="/docs"');
    expect(html).toContain("Reusable Cloud Brain playbooks curated nightly");
    expect(html).toContain("Saved Reels Ingestion");
    expect(html).toContain("Fallback Browser Quick-Import (no Gemini synthesis)");
    expect(html).not.toContain('data-act="ig_sync_now"');
    expect(html).not.toContain("Needs Cookie Refresh");
  });
});
