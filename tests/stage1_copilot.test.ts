import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  FabricCalendarService,
  parseIcsEvents,
} from "../src/services/calendar.js";
import {
  readFociSensor,
  readWearablesSensor,
} from "../src/services/sensors.js";
import {
  buildReminderActionKeyboard,
  collectContextForPrompt,
  evaluateCronCondition,
  formatCopilotPromptHtml,
  markdownToTelegramHtml,
  safeSendTelegram,
} from "../src/services/crons/scheduler.js";
import {
  appendDailyBetLog,
  buildStateProbePayload,
  parseShorthandOrOverride,
} from "../src/services/copilot.js";
import { writeMemoryRecord, type MemoryStoreOptions } from "../src/db/memory.js";
import { saveSong } from "../src/music/store.js";
import { createDefaultSong } from "../src/music/extractor.js";
import { runNightlyConsolidation } from "../src/ai/consolidation.js";
import { config } from "../src/config/env.js";
import { StudyDeckRegistry } from "../src/modules/study-decks/registry.js";
import { loadQuestionBank } from "../src/iitm/bank.js";
import type { CronJobRecord } from "../src/db/crons.js";

function makeBaseJob(overrides: Partial<CronJobRecord> = {}): CronJobRecord {
  const nowIso = new Date().toISOString();
  return {
    id: "cron_test_1",
    key: "copilot_ping",
    title: "Co-Pilot Check-in",
    userId: "test_operator",
    scheduleType: "cron",
    schedule: "0 */3 * * *",
    timezone: "Asia/Kolkata",
    jobType: "prompt",
    message: "Check state",
    channel: "telegram",
    enabled: true,
    nextRunAt: nowIso,
    runCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

describe("Fabric OS — Stage 1 Co-Pilot Context, Sensors, Calendar & Isolation", () => {
  let tempDir = "";
  let memoryOpts: MemoryStoreOptions = {};
  let prevMusicDir: string | undefined;
  let prevCalendarFile: string | undefined;
  let prevSkipFirestore: string | undefined;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-stage1-test-"));
    memoryOpts = {
      filePath: path.join(tempDir, "memory.json"),
      skipFirestore: true,
    };
    prevMusicDir = process.env.FABRIC_MUSIC_DIR;
    prevCalendarFile = process.env.FABRIC_CALENDAR_FILE;
    prevSkipFirestore = process.env.FABRIC_SKIP_FIRESTORE;
    process.env.FABRIC_MUSIC_DIR = path.join(tempDir, "music");
    process.env.FABRIC_CALENDAR_FILE = path.join(tempDir, "calendar_events.json");
    process.env.FABRIC_SKIP_FIRESTORE = "1";
  });

  afterAll(() => {
    if (prevMusicDir === undefined) delete process.env.FABRIC_MUSIC_DIR;
    else process.env.FABRIC_MUSIC_DIR = prevMusicDir;
    if (prevCalendarFile === undefined) delete process.env.FABRIC_CALENDAR_FILE;
    else process.env.FABRIC_CALENDAR_FILE = prevCalendarFile;
    if (prevSkipFirestore === undefined) delete process.env.FABRIC_SKIP_FIRESTORE;
    else process.env.FABRIC_SKIP_FIRESTORE = prevSkipFirestore;
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("1. parseIcsEvents handles folded lines, UTC/TZID/all-day dates, and fetchLiveEvents merges & dedups", async () => {
    const icsSample = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:ev-utc-1",
      "SUMMARY:Deep Systems Architecture",
      "DESCRIPTION:Line one\\nLine two\\, ",
      " folded",
      "DTSTART:20261220T090000Z",
      "DTEND:20261220T103000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-tz-2",
      "SUMMARY:IITM Study Sprint",
      "DTSTART;TZID=Asia/Kolkata:20261220T173000",
      "DTEND;TZID=Asia/Kolkata:20261220T183000",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-allday-3",
      "SUMMARY:Recovery Sunday",
      "DTSTART;VALUE=DATE:20261220",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-out-of-range",
      "SUMMARY:Next Month",
      "DTSTART:20270115T100000Z",
      "DTEND:20270115T110000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const min = new Date("2026-12-20T00:00:00Z");
    const max = new Date("2026-12-21T00:00:00Z");
    const parsed = parseIcsEvents(icsSample, min, max);
    expect(parsed.length).toBe(3);
    expect(parsed[0].title).toBe("Deep Systems Architecture");
    expect(parsed[0].description).toContain("Line one\nLine two, folded");
    expect(parsed[1].startTime).toBe("2026-12-20T12:00:00.000Z"); // 17:30 IST = 12:00 UTC
    expect(parsed[2].title).toBe("Recovery Sunday");

    // Local store + duplicate external merge
    const calPath = path.join(tempDir, "cal_merge.json");
    const calService = new FabricCalendarService(calPath);
    await calService.blockTime({
      title: "Deep Systems Architecture",
      startTime: "2026-12-20T09:00:00.000Z",
      durationMinutes: 90,
      category: "focus",
    });
    await calService.blockTime({
      title: "Local Evening Mobility",
      startTime: "2026-12-20T15:00:00.000Z",
      durationMinutes: 30,
      category: "break",
    });

    const mockFetcher = (async () =>
      ({
        ok: true,
        text: async () => icsSample,
      } as any)) as typeof fetch;

    const live = await calService.fetchLiveEvents({
      timeMin: min,
      timeMax: max,
      icsUrl: "https://calendar.example.com/feed.ics",
      fetcher: mockFetcher,
    });

    // 3 external + 1 non-duplicate local = 4 events, chronologically sorted
    expect(live.length).toBe(4);
    expect(live.filter((e) => e.title === "Deep Systems Architecture").length).toBe(1);
    expect(live.some((e) => e.title === "Local Evening Mobility")).toBe(true);
    expect(new Date(live[0].startTime).getTime()).toBeLessThanOrEqual(
      new Date(live[1].startTime).getTime()
    );
  });

  it("2. readFociSensor and readWearablesSensor enforce freshness & worn status gates", async () => {
    const now = new Date("2026-12-20T10:00:00.000Z");

    const fociFresh = await readFociSensor("u1", {
      now,
      firestoreData: {
        foci: {
          isWorn: true,
          mentalState: "flow",
          timestamp: "2026-12-20T09:45:00.000Z",
          breath: { respirationRate: 13.5, diaphragmaticDepth: 78 },
        },
      },
    });
    expect(fociFresh.available).toBe(true);
    expect(fociFresh.ageMinutes).toBe(15);

    const fociStale = await readFociSensor("u1", {
      now,
      firestoreData: {
        foci: {
          isWorn: true,
          mentalState: "focus",
          timestamp: "2026-12-20T09:00:00.000Z",
        },
      },
    });
    expect(fociStale.available).toBe(false);
    expect(fociStale.ageMinutes).toBe(60);

    const fociNotWorn = await readFociSensor("u1", {
      now,
      firestoreData: {
        foci: {
          isWorn: false,
          mentalState: "not_worn",
          timestamp: "2026-12-20T09:58:00.000Z",
        },
      },
    });
    expect(fociNotWorn.available).toBe(false);

    const wearablesFresh = await readWearablesSensor("u1", {
      now,
      snapshot: {
        userId: "u1",
        timestamp: new Date("2026-12-20T04:00:00.000Z"),
        date: "2026-12-20",
        source: "whoop",
        recovery: { score: 84 },
      },
    });
    expect(wearablesFresh.available).toBe(true);

    const wearablesStale = await readWearablesSensor("u1", {
      now,
      snapshot: {
        userId: "u1",
        timestamp: new Date("2026-12-19T10:00:00.000Z"), // 24h old > 18h
        date: "2026-12-19",
        source: "whoop",
        recovery: { score: 70 },
      },
    });
    expect(wearablesStale.available).toBe(false);
  });

  it("3. collectContextForPrompt supports exact memory:<domain>/<key> (>160 chars), test-key filtering, knowledge, music, calendar, and offline foci", async () => {
    const longPantryContent = "PANTRY_START " + "lentils chickpeas eggs spinach ".repeat(20) + "PANTRY_END";
    await writeMemoryRecord(
      {
        domain: "vitality",
        key: "pantry_staples_and_fridge",
        title: "Pantry Staples",
        content: longPantryContent,
        type: "fact",
      },
      memoryOpts
    );
    await writeMemoryRecord(
      {
        domain: "vitality",
        key: "mcp_qc_polluted_entry",
        title: "QC Junk",
        content: "Should be filtered out",
        type: "fact",
      },
      memoryOpts
    );

    await saveSong(
      createDefaultSong(
        {
          id: "stage1_focus_track",
          url: "https://www.youtube.com/watch?v=8GW6sLrK40k",
          title: "Resonance",
          artist: "HOME",
          duration: 212,
        },
        "Clean synthwave drive for deep coding flow",
        ["synthwave", "deep", "coding"]
      )
    );

    const job = makeBaseJob({
      contextSources: [
        "memory:vitality/pantry_staples_and_fridge",
        "memory:vitality",
        "knowledge:flow",
        "music:coding synthwave",
        "calendar",
        "foci",
      ],
    });

    const now = new Date("2026-12-20T09:30:00.000Z");
    const mockIcs = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:c1",
      "SUMMARY:Evening Co-Pilot Block",
      "DTSTART:20261220T110000Z",
      "DTEND:20261220T120000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const ctx = await collectContextForPrompt(job, {
      memoryStoreOptions: memoryOpts,
      now,
      icsUrl: "https://example.com/cal.ics",
      fetcher: (async () => ({ ok: true, text: async () => mockIcs } as any)) as typeof fetch,
      fociSensor: {
        source: "foci",
        available: false,
        updatedAt: null,
        staleAfterMinutes: 30,
        ageMinutes: null,
        payload: null,
      },
    });

    expect(ctx).toContain("PANTRY_END"); // > 160 chars preserved!
    expect(ctx).not.toContain("mcp_qc_polluted_entry");
    expect(ctx).toContain("Knowledge Vault (flow):");
    expect(ctx).toContain("Sonic Mind (coding synthwave):");
    expect(ctx).toContain("Resonance (HOME");
    expect(ctx).toContain("Evening Co-Pilot Block");
    expect(ctx).toContain("FOCI: offline/not worn — do not assume live breath telemetry");
  });

  it("4. evaluateCronCondition enforces if_silent_hours:6 and busyUntil suppression", async () => {
    const now = new Date("2026-12-20T12:00:00.000Z");
    const silentJob = makeBaseJob({ condition: "if_silent_hours:6" });

    const recentSignal = await evaluateCronCondition(silentJob, {
      now,
      userState: { lastHumanSignalAt: "2026-12-20T10:00:00.000Z" }, // 2h ago < 6h
    });
    expect(recentSignal.pass).toBe(false);
    expect(recentSignal.reason).toContain("< 6h");

    const oldSignal = await evaluateCronCondition(silentJob, {
      now,
      userState: { lastHumanSignalAt: "2026-12-20T04:00:00.000Z" }, // 8h ago >= 6h
    });
    expect(oldSignal.pass).toBe(true);

    const busyBlocked = await evaluateCronCondition(makeBaseJob({ jobType: "prompt" }), {
      now,
      userState: { busyUntil: "2026-12-20T13:30:00.000Z" },
    });
    expect(busyBlocked.pass).toBe(false);
    expect(busyBlocked.reason).toContain("busy/silence window");
  });

  it("5. parseShorthandOrOverride, appendDailyBetLog, buildStateProbePayload, and buildReminderActionKeyboard work accurately", async () => {
    expect(parseShorthandOrOverride("coast")).toEqual({
      kind: "override",
      action: "coast",
      raw: "coast",
    });
    expect(parseShorthandOrOverride("wild")).toEqual({
      kind: "override",
      action: "wild",
      raw: "wild",
    });
    expect(parseShorthandOrOverride("busy 2h")).toEqual({
      kind: "busy",
      durationMinutes: 120,
      label: "2h",
      raw: "busy 2h",
    });
    expect(parseShorthandOrOverride("B1 F1 J15 G15 S0 — egg fried rice")).toEqual({
      kind: "checkin",
      tokens: ["B1", "F1", "J15", "G15", "S0"],
      summary: "B1 F1 J15 G15 S0 — egg fried rice",
      raw: "B1 F1 J15 G15 S0 — egg fried rice",
    });
    expect(parseShorthandOrOverride("how does tcp congestion control work?")).toBeNull();

    const log1 = await appendDailyBetLog("B1 F1 J15 G15 S0 — egg fried rice", memoryOpts);
    const log2 = await appendDailyBetLog("Completed 20m walk", memoryOpts);
    expect(log1.lineCount).toBe(1);
    expect(log2.lineCount).toBe(2);
    expect(log2.content).toContain("egg fried rice");
    expect(log2.content).toContain("Completed 20m walk");

    const probe = buildStateProbePayload();
    expect(probe.text).toContain("3-SECOND STATE PROBE");
    for (const row of probe.keyboard.inline_keyboard) {
      for (const btn of row) {
        if ("callback_data" in btn && btn.callback_data) {
          expect(Buffer.byteLength(btn.callback_data, "utf8")).toBeLessThanOrEqual(64);
        }
      }
    }

    const promptKb = buildReminderActionKeyboard(makeBaseJob({ jobType: "prompt", key: "checkin_1" }));
    expect(promptKb).toBeDefined();
    const callbacks = promptKb!.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(callbacks).toEqual([
      "cp:done:checkin_1",
      "cp:coast:checkin_1",
      "cp:swap:checkin_1",
      "cp:wild:checkin_1",
      "cp:busy:2h:checkin_1",
    ]);
    for (const cb of callbacks) {
      expect(Buffer.byteLength(cb, "utf8")).toBeLessThanOrEqual(64);
    }
  });

  it("6. Empty-day consolidation guard sets silentDay=true and avoids writing synthetic axioms", async () => {
    const tmpGraphPath = path.join(tempDir, "empty_day_graph.json");
    const initialGraph = {
      nodes: [{ id: "dim_focus", type: "dimension", label: "Focus" }],
      edges: [],
      clusters: [],
    };
    fs.writeFileSync(tmpGraphPath, JSON.stringify(initialGraph, null, 2), "utf-8");

    const result = await runNightlyConsolidation({
      date: "2099-01-01",
      graphSummaryPath: tmpGraphPath,
      outputDir: path.join(tempDir, "consolidations"),
      skipFirestore: true,
      skipDiskWrite: true,
      customGitCommits: [],
      trades: [],
    });

    expect(result.silentDay).toBe(true);
    expect(result.inducedAxioms).toEqual([]);
    expect(result.graphUpdates.newNodes).toEqual([]);
    expect(result.graphUpdates.totalNodes).toBe(1);

    const afterGraph = JSON.parse(fs.readFileSync(tmpGraphPath, "utf-8"));
    expect(afterGraph.nodes.length).toBe(1);
  });

  it("7. markdownToTelegramHtml, formatCopilotPromptHtml, and safeSendTelegram render clean HTML with safe escaping and fallback", async () => {
    const rawMd = [
      "### Focus & Energy <Check>",
      "- **Protein**: 2 eggs + `chana_dal`",
      "- *Movement*: 10m walk [Dashboard](https://fabric-one-sage.vercel.app/dashboard)",
      "- Local note [scheduler.ts](file:///tmp/scheduler.ts)",
      "---",
      "> Stay *steady* & protect sleep.",
    ].join("\n");

    const htmlBody = markdownToTelegramHtml(rawMd);
    expect(htmlBody).toContain("<b>Focus &amp; Energy &lt;Check&gt;</b>");
    expect(htmlBody).toContain("▸ <b>Protein</b>: 2 eggs + <code>chana_dal</code>");
    expect(htmlBody).toContain(
      '▸ <i>Movement</i>: 10m walk <a href="https://fabric-one-sage.vercel.app/dashboard">Dashboard</a>'
    );
    expect(htmlBody).toContain("<code>scheduler.ts</code>");
    expect(htmlBody).not.toContain("file://");
    expect(htmlBody).not.toContain("---");
    expect(htmlBody).toContain("<blockquote>Stay <i>steady</i> &amp; protect sleep.</blockquote>");

    const card = formatCopilotPromptHtml(
      makeBaseJob({ title: "Midday <Pulse> & Reset", timezone: "Asia/Kolkata" }),
      rawMd,
      new Date("2026-12-20T07:00:00.000Z") // 12:30 IST
    );
    expect(card).toContain("🤖 <b>Midday &lt;Pulse&gt; &amp; Reset</b> · <code>12:30 IST</code>");
    expect(card).toContain("<blockquote>Stay <i>steady</i> &amp; protect sleep.</blockquote>");

    const calls: Array<{ text: string; opts: any }> = [];
    const fakeBot = {
      api: {
        sendMessage: async (_uid: string, text: string, opts: any) => {
          calls.push({ text, opts });
          if (opts?.parse_mode === "HTML") {
            throw new Error("400 Bad Request: can't parse entities");
          }
        },
      },
    };
    await safeSendTelegram(fakeBot as any, "u1", card, undefined, "HTML");
    expect(calls.length).toBe(2);
    expect(calls[0].opts.parse_mode).toBe("HTML");
    expect(calls[1].opts.parse_mode).toBeUndefined();
    expect(calls[1].text).not.toContain("<b>");
  });

  it("8. StudyDeckRegistry lists built-in decks, resolves aliases + jlpt-n3 starter, and backs loadQuestionBank", () => {
    const registry = new StudyDeckRegistry();
    const decks = registry.listDecks();
    const ids = decks.map((d) => d.id);
    expect(ids).toContain("cn");
    expect(ids).toContain("csd");
    expect(ids).toContain("bdbn");
    expect(ids).toContain("jlpt-n3");

    expect(registry.resolveDeck("networks")?.bankKey).toBe("Computer_Networks");
    expect(registry.resolveDeck("systems")?.bankKey).toBe("Computer_Systems_Design");
    expect(registry.resolveDeck("bio")?.bankKey).toBe("BDBN");
    expect(registry.resolveDeck("jp")?.id).toBe("jlpt-n3");
    expect(registry.resolveDeck("nonexistent-deck")).toBeNull();

    const cnBank = registry.loadDeckQuestions("cn");
    expect(cnBank).not.toBeNull();
    expect(cnBank!.questions.length).toBeGreaterThan(20);

    const jlptBank = registry.loadDeckQuestions("jlpt-n3");
    expect(jlptBank).not.toBeNull();
    expect(jlptBank!.title).toContain("JLPT N3");
    expect(jlptBank!.questions.length).toBeGreaterThanOrEqual(1);

    const fullBank = loadQuestionBank();
    expect(Object.keys(fullBank)).toContain("Computer_Networks");
    expect(Object.keys(fullBank)).toContain("JLPT_N3");
  });

  it("9. buildReminderActionKeyboard emits 2-per-row Bot API 9.4 styles and safeSendTelegram strips style on HTTP 400 before plain-text fallback", async () => {
    const kb = buildReminderActionKeyboard(makeBaseJob({ jobType: "prompt", key: "style_test" }));
    expect(kb).toBeDefined();

    // Verify 2-per-row layout: [Done, Coast], [Swap, Wild], [Busy 2h]
    const rows = kb!.inline_keyboard;
    expect(rows.length).toBe(3);
    expect(rows[0].length).toBe(2);
    expect(rows[1].length).toBe(2);
    expect(rows[2].length).toBe(1);

    const flatButtons = rows.flat() as Array<{ text: string; style?: string; callback_data?: string }>;
    expect(flatButtons[0].style).toBe("success"); // ✅ Done
    expect(flatButtons[1].style).toBeUndefined(); // 🌊 Coast (neutral)
    expect(flatButtons[2].style).toBe("primary"); // 🔀 Swap
    expect(flatButtons[3].style).toBeUndefined(); // 🎲 Wild (neutral)
    expect(flatButtons[4].style).toBe("danger"); // 🤫 Busy 2h

    // Case A: HTTP 400 due to button `style` -> retries WITH HTML preserved and `style` stripped
    const styleRetryCalls: Array<{ parseMode?: string; markup?: any }> = [];
    let attempt = 0;
    const styleRejectBot = {
      api: {
        sendMessage: async (_uid: string, _text: string, opts: any) => {
          attempt++;
          styleRetryCalls.push({
            parseMode: opts?.parse_mode,
            markup: opts?.reply_markup,
          });
          if (attempt === 1) {
            const err: any = new Error("400 Bad Request: invalid inline button style");
            err.error_code = 400;
            throw err;
          }
        },
      },
    };
    await safeSendTelegram(styleRejectBot as any, "u1", "<b>Ready</b>", kb, "HTML");
    expect(styleRetryCalls.length).toBe(2);
    expect(styleRetryCalls[0].parseMode).toBe("HTML");
    expect((styleRetryCalls[0].markup.inline_keyboard[0][0] as any).style).toBe("success");
    expect(styleRetryCalls[1].parseMode).toBe("HTML");
    expect((styleRetryCalls[1].markup.inline_keyboard[0][0] as any).style).toBeUndefined();

    // Case B: Both HTTP 400 on `style` AND HTML error -> strips `style`, then falls back to plain text without `style`
    const doubleFallbackCalls: Array<{ text: string; parseMode?: string; markup?: any }> = [];
    const htmlAndStyleRejectBot = {
      api: {
        sendMessage: async (_uid: string, text: string, opts: any) => {
          doubleFallbackCalls.push({
            text,
            parseMode: opts?.parse_mode,
            markup: opts?.reply_markup,
          });
          if (opts?.parse_mode) {
            const err: any = new Error("400 Bad Request: unsupported style / entity");
            err.error_code = 400;
            throw err;
          }
        },
      },
    };
    await safeSendTelegram(htmlAndStyleRejectBot as any, "u1", "<b>Focus & Test</b>", kb, "HTML");
    expect(doubleFallbackCalls.length).toBe(3);
    expect(doubleFallbackCalls[1].parseMode).toBe("HTML");
    expect((doubleFallbackCalls[1].markup.inline_keyboard[0][0] as any).style).toBeUndefined();
    expect(doubleFallbackCalls[2].parseMode).toBeUndefined();
    expect(doubleFallbackCalls[2].text).toBe("Focus & Test");
    expect((doubleFallbackCalls[2].markup.inline_keyboard[0][0] as any).style).toBeUndefined();
  });

  it("10. Compact Co-Pilot HTML formatting limits blockquotes to 1-2 lines and generalizes market/identity config", () => {
    expect(config.defaultMarketWatch).toBeTruthy();

    const longQuoteMd = [
      "### Focus Plan",
      "- Ship the core PR",
      "> Line one of quote",
      "> Line two of quote",
      "> Line three should not stay inside huge blockquote",
    ].join("\n");

    const html = markdownToTelegramHtml(longQuoteMd);
    expect(html).toContain("<b>Focus Plan</b>");
    expect(html).toContain("▸ Ship the core PR");
    expect(html).toContain("<blockquote>Line one of quote\nLine two of quote</blockquote>");
    expect(html).not.toContain("Line three should not stay inside huge blockquote</blockquote>");
  });
});
