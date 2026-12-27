import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import type { SqlExecutor, SqlValue } from "../src/graph.js";
import {
  CloudflareWorkspaceAdapter,
  type ComputerWorkspaceLike,
} from "../src/workspace.js";
import {
  getDayKeyForResetHour,
  LlmRouter,
} from "../src/llm_router.js";
import {
  buildMorningTwinReportCard,
  extractCritiqueScore,
  QuestEngine,
} from "../src/quests.js";

function createTestSql(): SqlExecutor {
  const db = new Database(":memory:");
  return {
    exec<T extends Record<string, unknown>>(
      query: string,
      ...params: SqlValue[]
    ): T[] {
      const stmt = db.query(query);
      if (stmt.columnNames.length > 0) {
        return stmt.all(...(params as any[])) as T[];
      }
      stmt.run(...(params as any[]));
      return [];
    },
  };
}

function createMemoryAdapter(): CloudflareWorkspaceAdapter {
  const rawFiles = new Map<string, string>();
  const dirs = new Set<string>(["/"]);
  const ws: ComputerWorkspaceLike = {
    fs: {
      async readFile(path: string): Promise<string> {
        const val = rawFiles.get(path);
        if (val === undefined) throw new Error(`ENOENT: ${path}`);
        return val;
      },
      async writeFile(path: string, content: string): Promise<void> {
        rawFiles.set(path, content);
      },
      async ls(prefix = "/"): Promise<string[]> {
        const normalized = prefix.endsWith("/") ? prefix : `${prefix}/`;
        return Array.from(rawFiles.keys()).filter(
          (k) => k.startsWith(normalized) || k === prefix
        );
      },
      async stat(path: string) {
        if (rawFiles.has(path)) {
          return { size: rawFiles.get(path)!.length, isDirectory: false };
        }
        if (dirs.has(path)) return { size: 0, isDirectory: true };
        throw new Error(`ENOENT: ${path}`);
      },
      async rm(path: string): Promise<void> {
        rawFiles.delete(path);
      },
      async mkdir(path: string): Promise<void> {
        dirs.add(path);
      },
    },
  };
  return new CloudflareWorkspaceAdapter({ workspace: ws });
}

describe("Phase 1.5 — Multi-Provider Quota-Burn Router", () => {
  test("enforces 80/20 headroom policy for background vs interactive modes", async () => {
    const sql = createTestSql();
    const router = new LlmRouter(sql, {
      GEMINI_API_KEY: "test-gemini-key",
    });
    router.initSchema();

    const now = new Date("2026-12-27T10:00:00.000Z");
    const dayKey = getDayKeyForResetHour(now, 8);

    // Push gemini_flash to 80% of 200 RPD (160)
    sql.exec(
      `INSERT INTO provider_quotas (
        provider_id, day_key, requests_used, tokens_used,
        daily_request_limit, daily_token_limit, cooldown_until, last_error, updated_at
      ) VALUES ('gemini_flash', ?, 160, 5000, 200, 250000, NULL, NULL, ?)`,
      dayKey,
      now.toISOString()
    );

    const snap = router.getQuotaSnapshot(now);
    const flash = snap.providers.find((p) => p.providerId === "gemini_flash")!;
    expect(flash.backgroundHeadroomOpen).toBe(false);
    expect(flash.interactiveHeadroomOpen).toBe(true);
    expect(flash.requestUtilizationPct).toBe(80);
  });

  test("fails over on HTTP 429 and sets cooldown on throttled provider", async () => {
    const sql = createTestSql();
    const router = new LlmRouter(sql, {
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
    });
    router.initSchema();

    const now = new Date("2026-12-27T10:00:00.000Z");
    const mockFetch: typeof fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response("Too Many Requests", { status: 429 });
      }
      if (url.includes("api.groq.com")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Groq fallback deliverable" } }],
            usage: { total_tokens: 142 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    const res = await router.generateWithWaterfall({
      prompt: "Synthesize test brief",
      mode: "background",
      fetcher: mockFetch,
      now,
    });

    expect(res.ok).toBe(true);
    expect(res.providerId).toBe("groq");
    expect(res.text).toBe("Groq fallback deliverable");
    expect(res.attemptedProviders).toEqual([
      "gemini_flash",
      "gemini_flash_lite",
      "groq",
    ]);

    const snap = router.getQuotaSnapshot(now);
    expect(snap.providers.find((p) => p.providerId === "gemini_flash")!.inCooldown).toBe(true);
    expect(snap.providers.find((p) => p.providerId === "groq")!.requestsUsed).toBe(1);
    expect(snap.providers.find((p) => p.providerId === "groq")!.tokensUsed).toBe(142);
  });

  test("resets daily counters automatically after reset window rollover", () => {
    const sql = createTestSql();
    const router = new LlmRouter(sql, { GROQ_API_KEY: "test-groq" });
    router.initSchema();

    const day1 = new Date("2026-12-26T22:00:00.000Z");
    const day2 = new Date("2026-12-27T01:00:00.000Z");

    sql.exec(
      `INSERT INTO provider_quotas (
        provider_id, day_key, requests_used, tokens_used,
        daily_request_limit, daily_token_limit, cooldown_until, last_error, updated_at
      ) VALUES ('groq', ?, 250, 90000, 500, 200000, NULL, 'old err', ?)`,
      getDayKeyForResetHour(day1, 0),
      day1.toISOString()
    );

    const snap = router.getQuotaSnapshot(day2);
    const groq = snap.providers.find((p) => p.providerId === "groq")!;
    expect(groq.requestsUsed).toBe(0);
    expect(groq.tokensUsed).toBe(0);
    expect(groq.lastError).toBeNull();
  });
});

describe("Phase 1.5 — Autonomous Quest Engine & Morning Twin Report", () => {
  test("seeds starter quests idempotently and supports steering actions", () => {
    const sql = createTestSql();
    const adapter = createMemoryAdapter();
    const router = new LlmRouter(sql, { GEMINI_API_KEY: "test-key" });
    router.initSchema();
    const engine = new QuestEngine(sql, adapter, router);
    engine.initSchema();

    expect(engine.ensureStarterQuests()).toBe(4);
    expect(engine.ensureStarterQuests()).toBe(0);

    const initial = engine.listQuests();
    expect(initial[0].slug).toBe("iitm-endterm-pyq-sprint");

    const boosted = engine.boostQuestPriority("iitm-endterm-pyq-sprint");
    expect(boosted?.priority).toBe(10);
    expect(boosted?.status).toBe("active");

    const rotated = engine.rotateToNextQuest("iitm-endterm-pyq-sprint");
    expect(rotated?.slug).toBe("nandan-kanan-launch-audit");
    expect(rotated?.status).toBe("active");

    const paused = engine.setQuestStatus("nandan-kanan-launch-audit", "paused");
    expect(paused?.status).toBe("paused");
  });

  test("runNextQuestStep writes markdown artifact and supports dryRun", async () => {
    const sql = createTestSql();
    const adapter = createMemoryAdapter();
    const router = new LlmRouter(sql, { GROQ_API_KEY: "test-groq" });
    router.initSchema();
    const engine = new QuestEngine(sql, adapter, router);
    engine.initSchema();
    engine.ensureStarterQuests();

    const now = new Date("2026-12-27T02:30:00.000Z"); // 08:00 IST
    const dryRes = await engine.runNextQuestStep({ dryRun: true, now });
    expect(dryRes.ok).toBe(true);
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.quest?.slug).toBe("iitm-endterm-pyq-sprint");

    const fakeMd = [
      "## Summary",
      "Extracted top 5 recurring TCP congestion control PYQ traps.",
      "## Concrete Deliverable",
      "- AIMD cwnd sawtooth equation check",
      "## Next 5-Minute Operator Action",
      "Solve 2 AIMD drills from Week 6.",
      "## Self-Critique",
      "Score: 9/10",
    ].join("\n");

    const mockFetch: typeof fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: fakeMd } }],
          usage: { total_tokens: 320 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const liveRes = await engine.runNextQuestStep({
      dryRun: false,
      now,
      fetcher: mockFetch,
    });
    expect(liveRes.ok).toBe(true);
    expect(liveRes.critiqueScore).toBe(9);
    expect(extractCritiqueScore(fakeMd)).toBe(9);
    expect(liveRes.providerId).toBe("groq");

    const artifact = await engine.readArtifact("iitm-endterm-pyq-sprint");
    expect(artifact).toContain("TCP congestion control PYQ traps");
    expect(artifact).toContain("Critique: 9/10");

    // Spacing gate prevents immediate rerun of the same quest
    const nextDue = engine.selectNextQuest({
      now: new Date(now.getTime() + 10 * 60_000),
    });
    expect(nextDue?.slug).not.toBe("iitm-endterm-pyq-sprint");

    // Build morning executive twin report card
    const runs = engine.listRunsSince(null);
    const questsById = new Map(engine.listQuests().map((q) => [q.id, q]));
    const card = buildMorningTwinReportCard({
      runs,
      questsById,
      quotaSnapshot: router.getQuotaSnapshot(now),
    });
    expect(card.html).toContain("Overnight Digital Twin Report");
    expect(card.html).toContain("IITM BS End-Term PYQ Sprint");
    expect(card.inlineKeyboard.inline_keyboard[0][0].callback_data).toBe(
      "cp:quest:push:iitm-endterm-pyq-sprint"
    );
  });
});
