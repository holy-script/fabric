import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
  buildNightShiftPromptCard,
  buildMorningTwinReportCard,
  QuestEngine,
} from "../src/quests.js";
import { LlmRouter } from "../src/llm_router.js";
import {
  CloudflareWorkspaceAdapter,
  type ComputerWorkspaceLike,
} from "../src/workspace.js";
import type { SqlExecutor, SqlValue } from "../src/graph.js";
import {
  prepareSpokenBriefingScript,
  pcmToWav,
  synthesizeSpeechCloud,
} from "../src/voice.js";
import { sendTelegramVoiceNote } from "../src/telegram.js";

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
      async ls(): Promise<string[]> {
        return Array.from(rawFiles.keys());
      },
      async stat(path: string) {
        if (rawFiles.has(path)) return { size: rawFiles.get(path)!.length, isDirectory: false };
        throw new Error(`ENOENT: ${path}`);
      },
      async rm(path: string): Promise<void> {
        rawFiles.delete(path);
      },
      async mkdir(): Promise<void> {},
    },
  };
  return new CloudflareWorkspaceAdapter({ workspace: ws });
}

describe("Cloud Brain — Night-Shift Handoff & Guaranteed Morning Twin Debrief", () => {
  test("buildNightShiftPromptCard exposes Approve / Swap / Custom / Rest buttons", () => {
    const sql = createTestSql();
    const router = new LlmRouter(sql, { GROQ_API_KEY: "test" });
    router.initSchema();
    const engine = new QuestEngine(sql, createMemoryAdapter(), router);
    engine.initSchema();
    engine.ensureStarterQuests();

    const card = buildNightShiftPromptCard({
      quests: engine.listQuests(10),
      freshSensors: [{ source: "4f_trade" }, { source: "github" }],
      quotaSnapshot: router.getQuotaSnapshot(),
    });

    expect(card.html).toContain("Night-Shift Handoff");
    expect(card.html).toContain("4f_trade, github");
    expect(card.spokenText).toContain("Good evening");

    const buttons = card.inlineKeyboard.inline_keyboard.flat();
    const callbacks = buttons
      .map((b) => b.callback_data)
      .filter((c): c is string => Boolean(c));
    expect(callbacks).toEqual([
      "twin:night:approve",
      "twin:night:swap",
      "twin:night:custom",
      "twin:night:rest",
    ]);
    expect(buttons.some((b) => b.url?.includes("/dashboard#twin"))).toBe(true);
  });

  test("buildMorningTwinReportCard renders honest 0-run card with Run Now button", () => {
    const sql = createTestSql();
    const router = new LlmRouter(sql, { GROQ_API_KEY: "test" });
    router.initSchema();

    const card = buildMorningTwinReportCard({
      runs: [],
      questsById: new Map(),
      quotaSnapshot: router.getQuotaSnapshot(),
      idleReason: "Rested overnight at your request.",
    });

    expect(card.html).toContain("0 overnight runs");
    expect(card.html).toContain("Rested overnight at your request.");
    expect(card.inlineKeyboard.inline_keyboard[0][0].callback_data).toBe("twin:run:now");
    expect(card.spokenText).toContain("zero runs");
  });
});

describe("Cloud Brain — Spoken Voice Briefings (Deepgram Aura + Gemini TTS Fallback)", () => {
  test("prepareSpokenBriefingScript strips HTML, URLs, emojis & caps length", () => {
    const script = prepareSpokenBriefingScript(
      "<b>Morning</b> 🚀 Visit https://example.com `code` <blockquote>Summary here.</blockquote>"
    );
    expect(script).not.toContain("<b>");
    expect(script).not.toContain("https://");
    expect(script).not.toContain("🚀");
    expect(script).toContain("Morning");
    expect(script).toContain("Summary here.");
  });

  test("pcmToWav wraps PCM bytes in valid RIFF/WAVE header", () => {
    const wav = pcmToWav(new Uint8Array(64), 24000);
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe("WAVE");
    expect(wav.length).toBe(108);
  });

  test("synthesizeSpeechCloud uses aura-1 primary, falls back to aura-2-en, then Gemini TTS", async () => {
    // 1. aura-1 primary succeeds with ReadableStream
    const modelsCalled1: string[] = [];
    const r1 = await synthesizeSpeechCloud({
      text: "Good morning operator.",
      env: {
        AI: {
          async run(model: string) {
            modelsCalled1.push(model);
            return new ReadableStream({
              start(controller) {
                controller.enqueue(new Uint8Array([1, 2, 3, 4]));
                controller.close();
              },
            });
          },
        },
      },
    });
    expect(r1.ok).toBe(true);
    expect(r1.provider).toBe("deepgram-aura-1");
    expect(r1.audioBytes?.length).toBe(4);
    expect(modelsCalled1).toEqual(["@cf/deepgram/aura-1"]);

    // 2. aura-1 fails -> aura-2-en succeeds
    const modelsCalled2: string[] = [];
    const r2 = await synthesizeSpeechCloud({
      text: "Fallback test.",
      env: {
        AI: {
          async run(model: string) {
            modelsCalled2.push(model);
            if (model.includes("aura-1")) throw new Error("aura-1 unavailable");
            return new Uint8Array([5, 6, 7]);
          },
        },
      },
    });
    expect(r2.ok).toBe(true);
    expect(r2.provider).toBe("deepgram-aura-2-en");
    expect(modelsCalled2).toEqual(["@cf/deepgram/aura-1", "@cf/deepgram/aura-2-en"]);

    // 3. AI binding absent -> Gemini TTS REST fallback succeeds
    const r3 = await synthesizeSpeechCloud({
      text: "Gemini TTS fallback.",
      env: { GEMINI_API_KEY: "test-key" },
      fetcher: (async () => {
        const b64 = btoa(String.fromCharCode(...new Uint8Array(32)));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { data: b64, mimeType: "audio/L16;rate=24000" } }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });
    expect(r3.ok).toBe(true);
    expect(r3.provider).toBe("gemini-tts");
    expect(r3.mimeType).toBe("audio/wav");
    expect(r3.audioBytes?.length).toBe(76);
  });

  test("sendTelegramVoiceNote uses sendVoice multipart and falls back to sendAudio", async () => {
    const endpoints: string[] = [];
    const r1 = await sendTelegramVoiceNote({
      botToken: "tok",
      chatId: "123",
      audioBytes: new Uint8Array([1, 2, 3]),
      caption: "Briefing",
      fetcher: (async (url: RequestInfo | URL) => {
        endpoints.push(String(url));
        if (String(url).includes("/sendVoice")) {
          return new Response("Bad Request", { status: 400 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    expect(r1.sent).toBe(true);
    expect(r1.method).toBe("sendAudio");
    expect(endpoints[0]).toContain("/sendVoice");
    expect(endpoints[1]).toContain("/sendAudio");
  });
});
