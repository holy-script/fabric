import { describe, it, expect, beforeEach } from "bun:test";
import { EventEmitter } from "events";
import type { IncomingMessage, ServerResponse } from "http";
import {
  computePublicAvailability,
  handlePublicContactSubmission,
  resolveAllowedOrigin,
  applyPublicCorsHeaders,
  escapeHtml,
  resetInMemoryRateLimits,
  publicAvailabilityHandler,
  publicContactHandler,
} from "../src/services/public-contact.js";

function createMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body = "";

  const res = {
    setHeader(key: string, value: string) {
      headers.set(key.toLowerCase(), value);
    },
    getHeader(key: string) {
      return headers.get(key.toLowerCase());
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
    },
  } as unknown as ServerResponse;

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
    getJson: () => (body ? JSON.parse(body) : null),
  };
}

function createMockReq(
  method: string,
  headers: Record<string, string | undefined> = {},
  body?: unknown
) {
  const emitter = new EventEmitter() as IncomingMessage & {
    method: string;
    headers: Record<string, string | string[] | undefined>;
    body?: unknown;
    socket: { remoteAddress: string };
  };
  emitter.method = method;
  emitter.headers = headers;
  emitter.socket = { remoteAddress: "203.0.113.10" };
  if (body !== undefined) {
    emitter.body = body;
  }
  return emitter;
}

describe("public-contact: IST availability", () => {
  it("reports online during active IST daytime hours", () => {
    // 2026-12-27T09:00:00Z === 14:30 IST
    const res = computePublicAvailability(
      new Date("2026-12-27T09:00:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(res.ok).toBe(true);
    expect(res.status).toBe("online");
    expect(res.label).toBe("Online · IST");
    expect(res.etaText).toBe("Typically replies within ~15–30 min");
    expect(res.istTime).toBe("14:30 IST");
    expect(res.timezone).toBe("Asia/Kolkata");
  });

  it("reports online at exact end boundary (08:00 IST) and before start (22:59 IST)", () => {
    // 02:30Z === 08:00 IST
    const morning = computePublicAvailability(
      new Date("2026-12-27T02:30:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(morning.status).toBe("online");
    expect(morning.istTime).toBe("08:00 IST");

    // 17:29Z === 22:59 IST
    const lateEvening = computePublicAvailability(
      new Date("2026-12-27T17:29:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(lateEvening.status).toBe("online");
    expect(lateEvening.istTime).toBe("22:59 IST");
  });

  it("reports quiet_hours during midnight wrap-around (23:00-08:00 IST)", () => {
    // 17:30Z === 23:00 IST
    const startQuiet = computePublicAvailability(
      new Date("2026-12-27T17:30:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(startQuiet.status).toBe("quiet_hours");
    expect(startQuiet.label).toBe("Quiet Hours · IST");
    expect(startQuiet.etaText).toBe("Replies next morning (IST)");
    expect(startQuiet.istTime).toBe("23:00 IST");

    // 18:30Z === 00:00 IST (next day)
    const midnight = computePublicAvailability(
      new Date("2026-12-27T18:30:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(midnight.status).toBe("quiet_hours");
    expect(midnight.istTime).toBe("00:00 IST");

    // 02:29Z === 07:59 IST
    const justBeforeMorning = computePublicAvailability(
      new Date("2026-12-27T02:29:00Z"),
      "23:00-08:00",
      "Asia/Kolkata"
    );
    expect(justBeforeMorning.status).toBe("quiet_hours");
    expect(justBeforeMorning.istTime).toBe("07:59 IST");
  });

  it("exposes strictly public fields only", () => {
    const res = computePublicAvailability(new Date("2026-12-27T09:00:00Z"));
    expect(Object.keys(res).sort()).toEqual([
      "etaText",
      "istTime",
      "label",
      "ok",
      "status",
      "timezone",
    ]);
  });
});

describe("public-contact: CORS allowlist", () => {
  it("allows GitHub Pages HTTPS origin and local dev loopback origins", () => {
    expect(resolveAllowedOrigin("https://holy-script.github.io")).toBe(
      "https://holy-script.github.io"
    );
    expect(resolveAllowedOrigin("http://localhost:4321")).toBe(
      "http://localhost:4321"
    );
    expect(resolveAllowedOrigin("http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000"
    );
    expect(resolveAllowedOrigin("https://localhost:5173")).toBe(
      "https://localhost:5173"
    );
  });

  it("rejects unknown or insecure origins", () => {
    expect(resolveAllowedOrigin("https://evil.example.com")).toBeNull();
    expect(resolveAllowedOrigin("http://holy-script.github.io")).toBeNull();
    expect(
      resolveAllowedOrigin("https://holy-script.github.io.evil.com")
    ).toBeNull();
    expect(resolveAllowedOrigin(undefined)).toBeNull();
  });

  it("applies CORS headers only for allowed origins", () => {
    const goodMock = createMockRes();
    applyPublicCorsHeaders(
      { headers: { origin: "https://holy-script.github.io" } },
      goodMock.res
    );
    expect(goodMock.headers.get("access-control-allow-origin")).toBe(
      "https://holy-script.github.io"
    );
    expect(goodMock.headers.get("vary")).toBe("Origin");

    const badMock = createMockRes();
    applyPublicCorsHeaders(
      { headers: { origin: "https://evil.example.com" } },
      badMock.res
    );
    expect(badMock.headers.get("access-control-allow-origin")).toBeUndefined();
    expect(badMock.headers.get("vary")).toBe("Origin");
  });
});

describe("public-contact: submission validation, honeypot, dryRun, rate limit, Telegram", () => {
  beforeEach(() => {
    resetInMemoryRateLimits();
  });

  const validPayload = {
    name: "Jane Recruiter",
    contact: "jane@example.com",
    topic: "Hiring",
    message: "Would love to chat about a Staff Systems role.",
  };

  it("traps bots via honeypot without invoking Telegram or rate limiting", async () => {
    let called = false;
    const res = await handlePublicContactSubmission(
      { ...validPayload, website: "https://spam.example.com" },
      "198.51.100.1",
      {
        useFirestoreRateLimit: false,
        telegramBotToken: "token",
        telegramChatId: "123",
        sendTelegram: async () => {
          called = true;
          return true;
        },
      }
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, accepted: true });
    expect(called).toBe(false);
  });

  it("rejects invalid payloads cleanly", async () => {
    const badName = await handlePublicContactSubmission(
      { ...validPayload, name: "" },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(badName.statusCode).toBe(400);
    expect(badName.body.ok).toBe(false);

    const tooLongName = await handlePublicContactSubmission(
      { ...validPayload, name: "a".repeat(81) },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(tooLongName.statusCode).toBe(400);

    const badContact = await handlePublicContactSubmission(
      { ...validPayload, contact: "a" },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(badContact.statusCode).toBe(400);

    const badTopic = await handlePublicContactSubmission(
      { ...validPayload, topic: "SpamTopic" },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(badTopic.statusCode).toBe(400);

    const shortMsg = await handlePublicContactSubmission(
      { ...validPayload, message: "hi" },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(shortMsg.statusCode).toBe(400);

    const longMsg = await handlePublicContactSubmission(
      { ...validPayload, message: "x".repeat(1001) },
      "198.51.100.2",
      { useFirestoreRateLimit: false }
    );
    expect(longMsg.statusCode).toBe(400);
  });

  it("supports dryRun: true without calling Telegram or consuming rate limit", async () => {
    let telegramCalls = 0;
    for (let i = 0; i < 5; i++) {
      const res = await handlePublicContactSubmission(
        { ...validPayload, dryRun: true },
        "198.51.100.3",
        {
          useFirestoreRateLimit: false,
          telegramBotToken: "token",
          telegramChatId: "123",
          sendTelegram: async () => {
            telegramCalls++;
            return true;
          },
        }
      );
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ ok: true, dryRun: true, validated: true });
    }
    expect(telegramCalls).toBe(0);
  });

  it("enforces max 3 real submissions per IP per rolling 60-minute window", async () => {
    const baseTime = new Date("2026-12-27T09:00:00Z");
    const ip = "198.51.100.9";
    let sent = 0;
    const sendTelegram = async () => {
      sent++;
      return true;
    };

    for (let i = 0; i < 3; i++) {
      const res = await handlePublicContactSubmission(validPayload, ip, {
        now: new Date(baseTime.getTime() + i * 1000),
        useFirestoreRateLimit: false,
        telegramBotToken: "token",
        telegramChatId: "123",
        sendTelegram,
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.delivered).toBe(true);
    }

    const fourth = await handlePublicContactSubmission(validPayload, ip, {
      now: new Date(baseTime.getTime() + 5 * 60 * 1000),
      useFirestoreRateLimit: false,
      telegramBotToken: "token",
      telegramChatId: "123",
      sendTelegram,
    });
    expect(fourth.statusCode).toBe(429);
    expect(fourth.body.ok).toBe(false);
    expect(String(fourth.body.error)).toContain("Rate limit exceeded");
    expect(sent).toBe(3);

    // After 60 minutes, rolling window clears
    const afterWindow = await handlePublicContactSubmission(validPayload, ip, {
      now: new Date(baseTime.getTime() + 61 * 60 * 1000),
      useFirestoreRateLimit: false,
      telegramBotToken: "token",
      telegramChatId: "123",
      sendTelegram,
    });
    expect(afterWindow.statusCode).toBe(200);
    expect(sent).toBe(4);
  });

  it("dispatches HTML-escaped Telegram card on success", async () => {
    let capturedText = "";
    const res = await handlePublicContactSubmission(
      {
        name: "Alice <script>alert(1)</script>",
        contact: "alice@example.com?a=1&b=2",
        topic: "Consulting",
        message: 'Interested in "Fabric" & AI systems > baseline',
      },
      "198.51.100.42",
      {
        now: new Date("2026-12-27T09:00:00Z"),
        quietHours: "23:00-08:00",
        timezone: "Asia/Kolkata",
        useFirestoreRateLimit: false,
        telegramBotToken: "bot-token",
        telegramChatId: "999",
        sendTelegram: async ({ text }) => {
          capturedText = text;
          return true;
        },
      }
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      delivered: true,
      etaText: "Typically replies within ~15–30 min",
    });
    expect(capturedText).toContain("<b>Portfolio Live Ping</b>");
    expect(capturedText).toContain("Alice &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(capturedText).toContain("alice@example.com?a=1&amp;b=2");
    expect(capturedText).toContain(
      "Interested in &quot;Fabric&quot; &amp; AI systems &gt; baseline"
    );
    expect(capturedText).toContain("14:30 IST");
    expect(escapeHtml("<&>\"'")).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  it("returns 503 when Telegram credentials are unavailable", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevChat = process.env.TELEGRAM_CHAT_ID;
    const prevUser = process.env.TELEGRAM_USER_ID;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    delete process.env.TELEGRAM_USER_ID;

    try {
      const res = await handlePublicContactSubmission(
        validPayload,
        "198.51.100.77",
        { useFirestoreRateLimit: false }
      );
      expect(res.statusCode).toBe(503);
      expect(res.body.ok).toBe(false);
    } finally {
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevChat !== undefined) process.env.TELEGRAM_CHAT_ID = prevChat;
      if (prevUser !== undefined) process.env.TELEGRAM_USER_ID = prevUser;
    }
  });
});

describe("public-contact: HTTP handlers", () => {
  it("handles OPTIONS preflight with 204 and CORS headers", async () => {
    const availRes = createMockRes();
    await publicAvailabilityHandler(
      createMockReq("OPTIONS", { origin: "https://holy-script.github.io" }),
      availRes.res
    );
    expect(availRes.getStatus()).toBe(204);
    expect(availRes.headers.get("access-control-allow-origin")).toBe(
      "https://holy-script.github.io"
    );

    const contactRes = createMockRes();
    await publicContactHandler(
      createMockReq("OPTIONS", { origin: "http://localhost:4321" }),
      contactRes.res
    );
    expect(contactRes.getStatus()).toBe(204);
    expect(contactRes.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:4321"
    );
  });

  it("serves GET availability and POST dryRun contact via HTTP handlers", async () => {
    const availRes = createMockRes();
    await publicAvailabilityHandler(
      createMockReq("GET", { origin: "https://holy-script.github.io" }),
      availRes.res
    );
    expect(availRes.getStatus()).toBe(200);
    expect(availRes.getJson().ok).toBe(true);
    expect(["online", "quiet_hours"]).toContain(availRes.getJson().status);

    const contactRes = createMockRes();
    await publicContactHandler(
      createMockReq(
        "POST",
        { origin: "https://holy-script.github.io" },
        {
          name: "CI Check",
          contact: "ci@example.com",
          topic: "General",
          message: "Automated dry-run verification payload.",
          dryRun: true,
        }
      ),
      contactRes.res
    );
    expect(contactRes.getStatus()).toBe(200);
    expect(contactRes.getJson()).toEqual({
      ok: true,
      dryRun: true,
      validated: true,
    });
  });

  it("returns 405 on unsupported HTTP methods", async () => {
    const availRes = createMockRes();
    await publicAvailabilityHandler(createMockReq("POST"), availRes.res);
    expect(availRes.getStatus()).toBe(405);

    const contactRes = createMockRes();
    await publicContactHandler(createMockReq("GET"), contactRes.res);
    expect(contactRes.getStatus()).toBe(405);
  });
});
