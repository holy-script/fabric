import { describe, expect, it } from "bun:test";
import {
  markdownToTelegramHtml,
  splitTelegramHtmlChunks,
  sendTelegramHtmlCard,
} from "../src/telegram.js";
import {
  buildMorningTwinReportCard,
  buildNightShiftPromptCard,
  type QuestRecord,
  type QuestRunRecord,
} from "../src/quests.js";
import {
  prepareSpokenBriefingScript,
  synthesizeIntelligentSpokenScript,
} from "../src/voice.js";

describe("cloud markdownToTelegramHtml", () => {
  it("converts Markdown syntax to Telegram HTML while escaping raw special chars", () => {
    const raw = [
      "### Morning Focus",
      "**Bold item** and __also bold__ with *italic* and `inline_code`.",
      "- First point with x < y & z > 1",
      "- Read [Fabric HQ](https://fabric-hq.vercel.app/dashboard#twin)",
    ].join("\n");

    const html = markdownToTelegramHtml(raw);
    expect(html).toContain("<b>Morning Focus</b>");
    expect(html).toContain("<b>Bold item</b>");
    expect(html).toContain("<b>also bold</b>");
    expect(html).toContain("<i>italic</i>");
    expect(html).toContain("<code>inline_code</code>");
    expect(html).toContain("• First point with x &lt; y &amp; z &gt; 1");
    expect(html).toContain('<a href="https://fabric-hq.vercel.app/dashboard#twin">Fabric HQ</a>');
    expect(html).not.toContain("**");
    expect(html).not.toContain("###");
  });

  it("preserves existing valid Telegram HTML tags", () => {
    const raw = '<b>Header</b>\n<blockquote>Keep <i>this</i> and <code>val_1</code> &amp; raw &lt;tag&gt;</blockquote>';
    const html = markdownToTelegramHtml(raw);
    expect(html).toContain("<b>Header</b>");
    expect(html).toContain("<blockquote>Keep <i>this</i> and <code>val_1</code>");
    expect(html).toContain("</blockquote>");
    expect(html).not.toContain("&lt;b&gt;");
  });
});

describe("cloud splitTelegramHtmlChunks", () => {
  it("splits long HTML without dropping text or splitting mid-word and balances tags", () => {
    const para =
      "<b>Section</b>\n<blockquote>" +
      "Autonomous synthesis completed cleanly across multiple paragraphs with complete sentences. ".repeat(18) +
      "</blockquote>";
    const longHtml = [para, para, para, para].join("\n\n");
    expect(longHtml.length).toBeGreaterThan(4500);

    const chunks = splitTelegramHtmlChunks(longHtml, 3800);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(3800);
      // Every opened tag must be closed within the same chunk
      const openBq = (chunk.match(/<blockquote>/g) || []).length;
      const closeBq = (chunk.match(/<\/blockquote>/g) || []).length;
      expect(openBq).toBe(closeBq);
      const openB = (chunk.match(/<b>/g) || []).length;
      const closeB = (chunk.match(/<\/b>/g) || []).length;
      expect(openB).toBe(closeB);
    }

    const combinedText = chunks
      .map((c) => c.replace(/<[^>]+>/g, ""))
      .join(" ")
      .replace(/\s+/g, " ");
    expect(combinedText).toContain("Autonomous synthesis completed cleanly");
  });

  it("sendTelegramHtmlCard sends chunks sequentially and attaches inlineKeyboard only to the final chunk", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body || "{}")));
      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
    };

    const longHtml = Array.from({ length: 12 }, (_, i) => `<b>Part ${i + 1}</b>\n${"Complete sentence. ".repeat(25)}`).join(
      "\n\n"
    );
    const res = await sendTelegramHtmlCard({
      botToken: "test-token",
      chatId: "123",
      html: longHtml,
      inlineKeyboard: { inline_keyboard: [[{ text: "Open", url: "https://fabric-hq.vercel.app/dashboard#twin" }]] },
      fetcher: mockFetch as typeof fetch,
    });

    expect(res.sent).toBe(true);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < calls.length - 1; i++) {
      expect(calls[i].reply_markup).toBeUndefined();
    }
    expect(calls[calls.length - 1].reply_markup).toBeDefined();
  });
});

describe("cloud quest cards (zero truncation + Open in Fabric HQ button)", () => {
  it("preserves full quest summary with formatted Markdown-to-HTML and adds Open in Fabric HQ URL button", () => {
    const longGoal =
      "Complete the entire **Computer Networks** revision deck covering TCP congestion control, Dijkstra routing, and BGP path selection without skipping edge cases.";
    const longSummary =
      "### Revision Complete\nSynthesized **TCP Reno** vs `CUBIC` comparisons across all 4 past exams with verified derivations and practice prompts.";

    const quest: QuestRecord = {
      id: "q_1",
      slug: "iitm-cn-sprint",
      title: "CN Revision Sprint",
      goal: longGoal,
      priority: 1,
      status: "active",
      run_count: 1,
      max_runs: 10,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as QuestRecord;

    const run: QuestRunRecord = {
      id: "r_1",
      quest_id: "q_1",
      status: "completed",
      summary: longSummary,
      critique_score: 9,
      created_at: new Date().toISOString(),
    } as QuestRunRecord;

    const nightCard = buildNightShiftPromptCard({
      quests: [quest],
      freshSensors: [{ source: "foci" }],
      quotaSnapshot: { aggregateBurnPct: 22, targetBurnPct: 80, providers: [] } as any,
    });
    expect(nightCard.html).toContain("without skipping edge cases.");
    expect(nightCard.html).not.toContain("**Computer Networks**");
    expect(nightCard.html).toContain("<b>Computer Networks</b>");

    const morningCard = buildMorningTwinReportCard({
      runs: [run],
      questsById: new Map([[quest.id, quest]]),
      quotaSnapshot: { aggregateBurnPct: 41, targetBurnPct: 80, providers: [] } as any,
      publicBaseUrl: "https://fabric-hq.vercel.app",
    });
    expect(morningCard.html).toContain("with verified derivations and practice prompts.");
    expect(morningCard.html).toContain("<b>TCP Reno</b>");
    expect(morningCard.html).toContain("<code>CUBIC</code>");
    expect(morningCard.html).not.toContain("###");
    expect(morningCard.html).not.toContain("**");

    const allButtons = morningCard.inlineKeyboard.inline_keyboard.flat();
    const openBtn = allButtons.find((b) => b.url?.includes("/dashboard#twin"));
    expect(openBtn).toBeDefined();
    expect(openBtn?.text).toContain("Open in Fabric HQ");
    expect(openBtn?.url).toBe("https://fabric-hq.vercel.app/dashboard#twin");
  });
});

describe("cloud intelligent spoken script synthesizer", () => {
  it("strips slash commands, button boilerplate, IDs, and markdown without mid-word truncation", () => {
    const raw = [
      "<b>Overnight Digital Twin Report</b>",
      "Run `/quests` or /voice off to adjust.",
      "Tap Approve Night Shift to continue. Use the buttons to mark it Useful, Go Deeper, or Pivot.",
      "ID: 8f9a1b2c-3d4e-5f6a-7b8c-9d0e1f2a3b4c",
      "Completed **TCP Reno** summary across all four past exams. Next priority is solving one timed mock paper before noon.",
    ].join("\n");

    const script = prepareSpokenBriefingScript(raw, 1400);
    expect(script).not.toContain("/quests");
    expect(script).not.toContain("/voice");
    expect(script).not.toContain("Tap Approve");
    expect(script).not.toContain("Use the buttons");
    expect(script).not.toContain("8f9a1b2c-3d4e");
    expect(script).toContain("Completed TCP Reno summary");
    expect(script).toContain("timed mock paper before noon.");
  });

  it("uses Gemini when available and gracefully falls back when LLM fails", async () => {
    const raw = "Overnight report: completed TCP summary. Run /quests to inspect. Tap Useful below.";

    const okFetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "Good morning, Palash. Overnight I wrapped up your TCP summary. Your one clear priority today is a focused timed mock paper before noon.",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );

    const resOk = await synthesizeIntelligentSpokenScript(raw, {
      geminiApiKey: "fake-key",
      fetcher: okFetch as typeof fetch,
    });
    expect(resOk.source).toBe("gemini");
    expect(resOk.script).toContain("Good morning, Palash");
    expect(resOk.script).not.toContain("/quests");

    const failFetch = async () => new Response("error", { status: 500 });
    const resFallback = await synthesizeIntelligentSpokenScript(raw, {
      geminiApiKey: "fake-key",
      fetcher: failFetch as typeof fetch,
    });
    expect(resFallback.source).toBe("fallback");
    expect(resFallback.script).not.toContain("/quests");
    expect(resFallback.script).not.toContain("Tap Useful");
    expect(resFallback.script).toContain("completed TCP summary");
  });
});
