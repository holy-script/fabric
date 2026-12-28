import { describe, expect, it } from "bun:test";
import {
  markdownToTelegramHtml,
  splitTelegramHtmlChunks,
  safeSendTelegram,
} from "../src/services/crons/scheduler.js";
import {
  cleanTextForSpeech,
  synthesizeIntelligentSpokenScript,
} from "../src/services/tts.js";

describe("root markdownToTelegramHtml & chunking", () => {
  it("converts markdown to safe Telegram HTML without breaking existing tags", () => {
    const md = "### Daily Brief\n**Focus**: _sharp_ and `cron_ok` with a < b & c > d.\n- Step [Open](https://fabric-hq.vercel.app/dashboard#twin)";
    const html = markdownToTelegramHtml(md);
    expect(html).toContain("<b>Daily Brief</b>");
    expect(html).toContain("<b>Focus</b>");
    expect(html).toContain("<i>sharp</i>");
    expect(html).toContain("<code>cron_ok</code>");
    expect(html).toContain("a &lt; b &amp; c &gt; d");
    expect(html).toContain("▸ Step");
    expect(html).toContain('<a href="https://fabric-hq.vercel.app/dashboard#twin">Open</a>');
  });

  it("splits long Telegram HTML messages cleanly and sends replyMarkup only on the last chunk", async () => {
    const sent: Array<{ text: string; parseMode?: string; hasMarkup: boolean }> = [];
    const mockBot = {
      api: {
        sendMessage: async (_userId: string, text: string, opts?: any) => {
          sent.push({
            text,
            parseMode: opts?.parse_mode,
            hasMarkup: Boolean(opts?.reply_markup),
          });
          return {};
        },
      },
    } as any;

    const longBody = Array.from({ length: 14 }, (_, i) => `### Block ${i + 1}\n${"Grounded focus keeps momentum compounding. ".repeat(14)}`).join("\n\n");
    const chunks = splitTelegramHtmlChunks(markdownToTelegramHtml(longBody), 3800);
    expect(chunks.length).toBeGreaterThanOrEqual(2);

    await safeSendTelegram(mockBot, "1131646846", longBody, { inline_keyboard: [[{ text: "Done", callback_data: "ok" }]] } as any, "HTML");
    expect(sent.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < sent.length - 1; i++) {
      expect(sent[i].hasMarkup).toBe(false);
    }
    expect(sent[sent.length - 1].hasMarkup).toBe(true);
    expect(sent[0].parseMode).toBe("HTML");
  });
});

describe("root cleanTextForSpeech & intelligent spoken script", () => {
  it("strips slash commands, button boilerplate, IDs, and caps at sentence boundary", () => {
    const raw =
      "Morning check-in. Run /quests to inspect queue. Tap Approve below. Use the buttons to snooze. " +
      "Your top priority is shipping the verification suite cleanly.";
    const cleaned = cleanTextForSpeech(raw);
    expect(cleaned).not.toContain("/quests");
    expect(cleaned).not.toContain("Tap Approve");
    expect(cleaned).not.toContain("Use the buttons");
    expect(cleaned).toContain("top priority is shipping the verification suite cleanly.");
  });

  it("synthesizes via Gemini when configured and falls back cleanly when offline", async () => {
    const raw = "### Briefing\nCompleted 2 quests. Run /voice off anytime. Tap Useful.";
    const ok = await synthesizeIntelligentSpokenScript(raw, {
      geminiApiKey: "fake",
      fetcher: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: "Good morning, Palash. Two quests finished overnight. Focus on your top priority first today." }],
                },
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    expect(ok.source).toBe("gemini");
    expect(ok.script).toContain("Good morning, Palash");

    const fallback = await synthesizeIntelligentSpokenScript(raw, {
      geminiApiKey: "fake",
      fetcher: (async () => new Response("err", { status: 503 })) as typeof fetch,
    });
    expect(fallback.source).toBe("fallback");
    expect(fallback.script).not.toContain("/voice");
    expect(fallback.script).not.toContain("Tap Useful");
  });
});
