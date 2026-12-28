import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { buildTradeFromCheckin } from "../src/bot/handlers/message.js";
import {
  generateSpokenBriefingAudio,
  pcmToWavBuffer,
  cleanTextForSpeech,
} from "../src/services/tts.js";
import {
  sendTwinNightShiftAction,
  sendTwinFeedback,
  triggerTwinQuestStep,
  synthesizeCloudVoice,
  setCloudVoiceBriefings,
} from "../src/services/cloud-bridge.js";
import {
  executeCronJob,
  shouldDeliverVoiceBriefing,
} from "../src/services/crons/scheduler.js";
import type { CronJobRecord } from "../src/db/crons.js";
import {
  buildCookieHeader,
  parseCookieString,
  validateInstagramCookieSafety,
  fetchNewSavedReels,
} from "../src/integrations/instagram/saved-poller.js";

function makePromptJob(overrides: Partial<CronJobRecord> = {}): CronJobRecord {
  const nowIso = new Date().toISOString();
  return {
    id: "cron_voice_1",
    key: "dawn_ignition",
    title: "Dawn Ignition Briefing",
    userId: "1131646846",
    scheduleType: "cron",
    schedule: "0 8 * * *",
    timezone: "Asia/Kolkata",
    jobType: "prompt",
    message: "Give me today's 3 crisp priorities.",
    channel: "telegram",
    enabled: true,
    nextRunAt: nowIso,
    runCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

describe("Unified Bundles — A1: Check-In 4F Trade & Twin Cloud Bridge", () => {
  const savedUrl = process.env.FABRIC_CLOUD_BRAIN_URL;
  const savedSecret = process.env.FABRIC_API_SECRET;

  beforeEach(() => {
    process.env.FABRIC_CLOUD_BRAIN_URL = "https://brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "secret-xyz";
  });

  afterEach(() => {
    if (savedUrl === undefined) delete process.env.FABRIC_CLOUD_BRAIN_URL;
    else process.env.FABRIC_CLOUD_BRAIN_URL = savedUrl;
    if (savedSecret === undefined) delete process.env.FABRIC_API_SECRET;
    else process.env.FABRIC_API_SECRET = savedSecret;
  });

  test("buildTradeFromCheckin derives structured 4F Trade with tags & focus hours", () => {
    const trade = buildTradeFromCheckin("1131646846", "B1 F1 J15", ["B1", "F1", "J15"]);
    expect(trade.userId).toBe("1131646846");
    expect(trade.moduleName).toBe("Daily Bets");
    expect(trade.tradeType).toBe("builder");
    expect(trade.focusActualHours).toBe(1.25);
    expect(trade.tags).toContain("checkin");
    expect(trade.tags).toContain("daily-bet");
    expect(trade.tags).toContain("b1");
    expect(trade.tags).toContain("f1");
    expect(trade.energyDelta).toBe(1);
  });

  test("Twin Cloud Bridge helpers call the right endpoints", async () => {
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if (String(input).endsWith("/voice/speak")) {
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "X-Fabric-Voice-Provider": "deepgram-aura-1",
          },
        });
      }
      return new Response(JSON.stringify({ ok: true, summary: "Done" }), { status: 200 });
    }) as typeof fetch;

    const r1 = await sendTwinNightShiftAction({ action: "approve" }, { fetcher });
    const r2 = await sendTwinFeedback({ rating: "deeper", questSlug: "iitm-cn" }, { fetcher });
    const r3 = await triggerTwinQuestStep({ force: true }, { fetcher });
    const r4 = await setCloudVoiceBriefings(false, { fetcher });
    const r5 = await synthesizeCloudVoice({ text: "Good morning" }, { fetcher });

    expect(r1.sent).toBe(true);
    expect(r2.sent).toBe(true);
    expect(r3.sent).toBe(true);
    expect(r4.sent).toBe(true);
    expect(r5.ok).toBe(true);
    expect(r5.provider).toBe("deepgram-aura-1");
    expect(r5.buffer?.length).toBe(4);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/twin/night-shift",
      "/twin/feedback",
      "/quests/run",
      "/twin/voice-settings",
      "/voice/speak",
    ]);
  });
});

describe("Unified Bundles — B2: Spoken Briefings TTS Fallback & Cron Delivery", () => {
  test("cleanTextForSpeech strips HTML/Markdown and pcmToWavBuffer emits RIFF/WAVE header", () => {
    const cleaned = cleanTextForSpeech("<b>Hello</b> [World](https://example.com) `code` *ok*");
    expect(cleaned).toBe("Hello World code ok");
    const wav = pcmToWavBuffer(Buffer.alloc(100), 24000);
    expect(wav.slice(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.slice(8, 12).toString("ascii")).toBe("WAVE");
    expect(wav.length).toBe(144);
  });

  test("generateSpokenBriefingAudio uses Cloud Brain first, then Gemini TTS, then Edge TTS", async () => {
    // 1. Cloud Brain succeeds
    const cloudRes = await generateSpokenBriefingAudio("Morning briefing.", {
      cloudBridgeOptions: {
        baseUrl: "https://brain.example.workers.dev",
        apiSecret: "sec",
      },
      fetcher: (async () =>
        new Response(new Uint8Array([10, 20, 30]), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "X-Fabric-Voice-Provider": "deepgram-aura-1",
          },
        })) as typeof fetch,
    });
    expect(cloudRes.provider).toBe("deepgram-aura-1");
    expect(cloudRes.buffer.length).toBe(3);

    // 2. Cloud fails -> Gemini TTS succeeds
    const geminiRes = await generateSpokenBriefingAudio("Morning briefing.", {
      cloudBridgeOptions: { baseUrl: "https://brain.example.workers.dev", apiSecret: "sec" },
      geminiApiKey: "fake-gem-key",
      fetcher: (async (input: RequestInfo | URL) => {
        if (String(input).includes("brain.example.workers.dev")) {
          return new Response("down", { status: 502 });
        }
        const pcmB64 = Buffer.alloc(64, 1).toString("base64");
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { inlineData: { data: pcmB64, mimeType: "audio/L16;rate=24000" } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch,
    });
    expect(geminiRes.provider).toBe("gemini-tts");
    expect(geminiRes.filename).toBe("fabric_briefing.wav");
    expect(geminiRes.buffer.slice(0, 4).toString("ascii")).toBe("RIFF");

    // 3. Cloud + Gemini fail -> Edge TTS fallback succeeds
    const edgeRes = await generateSpokenBriefingAudio("Morning briefing.", {
      cloudBridgeOptions: { baseUrl: "" },
      geminiApiKey: "",
      edgeSynthesizer: async () => Buffer.from([7, 8, 9]),
    });
    expect(edgeRes.provider).toBe("msedge-tts");
    expect(edgeRes.buffer.length).toBe(3);
  });

  test("shouldDeliverVoiceBriefing identifies daily briefings and respects deliverAsVoice", () => {
    expect(shouldDeliverVoiceBriefing(makePromptJob({ key: "dawn_ignition" }))).toBe(true);
    expect(shouldDeliverVoiceBriefing(makePromptJob({ key: "evening_pivot" }))).toBe(true);
    expect(shouldDeliverVoiceBriefing(makePromptJob({ key: "random_ping" }))).toBe(false);
    expect(shouldDeliverVoiceBriefing(makePromptJob({ key: "random_ping", deliverAsVoice: true }))).toBe(true);
    expect(shouldDeliverVoiceBriefing(makePromptJob({ key: "dawn_ignition", deliverAsVoice: false }))).toBe(false);
    expect(shouldDeliverVoiceBriefing(makePromptJob({ jobType: "briefing", key: "morning_briefing" }))).toBe(true);
  });

  test("executeCronJob attaches voice note for daily briefings and preserves text when TTS fails", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-voice-cron-"));
    try {
      const storeOptions = {
        filePath: path.join(tmpDir, "jobs.json"),
        skipFirestore: true,
        skipWakeupSync: true,
        seedDefaults: false,
      };
      const job = makePromptJob();

      let textSent = 0;
      let voiceSent = 0;
      const okRes = await executeCronJob(job, {
        storeOptions,
        manualTrigger: true,
        userState: { voiceBriefings: true },
        promptGenerator: async () => "Focus on IITM Networks today.",
        telegramSender: async () => {
          textSent++;
        },
        voiceSynthesizer: async () => ({
          buffer: Buffer.from([1, 2, 3]),
          filename: "fabric_briefing.mp3",
          mimeType: "audio/mpeg",
          provider: "deepgram-aura-1",
        }),
        voiceBriefingSender: async () => {
          voiceSent++;
        },
      });
      expect(okRes.status).toBe("ok");
      expect(textSent).toBe(1);
      expect(voiceSent).toBe(1);
      expect(okRes.deliveredChannels).toContain("voice");

      // TTS failure must NOT fail text delivery
      let textSent2 = 0;
      const resilientRes = await executeCronJob(job, {
        storeOptions,
        manualTrigger: true,
        userState: { voiceBriefings: true },
        promptGenerator: async () => "Focus on IITM Networks today.",
        telegramSender: async () => {
          textSent2++;
        },
        voiceSynthesizer: async () => {
          throw new Error("TTS outage");
        },
      });
      expect(resilientRes.status).toBe("ok");
      expect(textSent2).toBe(1);
      expect(resilientRes.deliveredChannels).toContain("telegram");
      expect(resilientRes.deliveredChannels).not.toContain("voice");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Unified Bundles — C2: Hardened Ban-Safe Instagram Cookie Poller", () => {
  test("never injects fake csrftoken and preserves full browser cookies verbatim", () => {
    const headerBare = buildCookieHeader("123456%3Aabcdef");
    expect(headerBare).not.toContain("ig_csrf_token");
    expect(headerBare).toContain("sessionid=123456%3Aabcdef;");
    expect(headerBare).toContain("ds_user_id=123456;");

    const rawFull =
      "sessionid=123456%3Aabcdef; ds_user_id=123456; csrftoken=real_csrf_99; mid=MID1; ig_did=DID2; rur=RUR3; datr=DATR4";
    const parsed = parseCookieString(rawFull);
    expect(parsed.csrfToken).toBe("real_csrf_99");
    expect(parsed.rawCookieHeader).toContain("mid=MID1");
    expect(parsed.rawCookieHeader).toContain("ig_did=DID2");
    expect(parsed.rawCookieHeader).toContain("rur=RUR3");
    expect(parsed.rawCookieHeader).toContain("datr=DATR4");
    expect(validateInstagramCookieSafety(parsed).safe).toBe(true);
    expect(validateInstagramCookieSafety(parseCookieString("123456%3Aabcdef")).safe).toBe(false);
  });

  test("enforces single-request cap (no GraphQL double-tap) and trips circuit-breaker on 302/checkpoint", async () => {
    const fullCookie = "sessionid=123456%3Aabc; ds_user_id=123456; csrftoken=real_csrf_tok";

    // Empty JSON response -> exactly 1 request, NO GraphQL fallback call
    let reqCount = 0;
    const items = await fetchNewSavedReels(fullCookie, 10, {
      jitterMaxMs: 0,
      skipPauseCheck: true,
      fetcher: (async () => {
        reqCount++;
        return new Response(JSON.stringify({ items: [], more_available: true, next_max_id: "p2" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch,
    });
    expect(items.length).toBe(0);
    expect(reqCount).toBe(1);

    // 302 redirect trips circuit-breaker pause
    let trippedReason = "";
    await expect(
      fetchNewSavedReels(fullCookie, 10, {
        jitterMaxMs: 0,
        skipPauseCheck: true,
        onChallenge: async (reason) => {
          trippedReason = reason;
        },
        fetcher: (async () => new Response("", { status: 302 })) as typeof fetch,
      })
    ).rejects.toThrow(/challenge_detected/i);
    expect(trippedReason).toContain("302");

    // HTML login challenge trips circuit-breaker
    let trippedHtml = "";
    await expect(
      fetchNewSavedReels(fullCookie, 10, {
        jitterMaxMs: 0,
        skipPauseCheck: true,
        onChallenge: async (reason) => {
          trippedHtml = reason;
        },
        fetcher: (async () =>
          new Response("<html><body>Please login checkpoint_required</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          })) as typeof fetch,
      })
    ).rejects.toThrow(/challenge_detected/i);
    expect(trippedHtml).toContain("HTML");
  });
});
