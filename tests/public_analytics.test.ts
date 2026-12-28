import { describe, it, expect, beforeEach } from "bun:test";
import { EventEmitter } from "events";
import type { IncomingMessage, ServerResponse } from "http";
import {
  resolveAllowedOrigin,
  applyPublicCorsHeaders,
  handlePublicContactSubmission,
  resetInMemoryRateLimits,
  sanitizeSessionContext,
  formatSessionContextLine,
} from "../src/services/public-contact.js";
import {
  MAX_EVENT_BODY_BYTES,
  isBotUserAgent,
  validateAnalyticsEvent,
  computeVisitorHash,
  extractGeoFromHeaders,
  processPortfolioAnalyticsEvent,
  publicAnalyticsEventHandler,
  getPortfolioAnalyticsSummary,
  formatWeeklyPortfolioDigest,
  resetPortfolioAnalyticsState,
  type PortfolioDailyDoc,
  type PortfolioRollupStore,
  type PortfolioTotalsDoc,
} from "../src/services/public-analytics.js";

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
  emitter.socket = { remoteAddress: "203.0.113.55" };
  if (body !== undefined) {
    emitter.body = body;
  }
  return emitter;
}

function createInMemoryStore() {
  const totals: PortfolioTotalsDoc = {
    pageViews: 0,
    uniques: 0,
    intentClicks: 0,
    refHits: 0,
    updatedAt: null,
  };
  const dailyMap = new Map<string, PortfolioDailyDoc>();
  const recordedRaw: Array<Record<string, unknown>> = [];

  const getOrCreateDaily = (date: string): PortfolioDailyDoc => {
    let doc = dailyMap.get(date);
    if (!doc) {
      doc = {
        date,
        pageViews: 0,
        uniques: 0,
        paths: {},
        referrers: {},
        refs: {},
        utms: {},
        countries: {},
        cities: {},
        intents: {},
        scrollDepths: {},
        dwellSecondsSum: 0,
        dwellSamples: 0,
        themes: {},
        viewports: {},
      };
      dailyMap.set(date, doc);
    }
    return doc;
  };

  const store: PortfolioRollupStore = {
    async recordEvent({ istDate, event, geo, isUniqueToday, nowIso }) {
      recordedRaw.push({ istDate, event, geo, isUniqueToday, nowIso });
      const doc = getOrCreateDaily(istDate);
      totals.updatedAt = nowIso;

      if (isUniqueToday) {
        totals.uniques += 1;
        doc.uniques += 1;
      }

      if (event.type === "page_view") {
        totals.pageViews += 1;
        doc.pageViews += 1;
        doc.paths[event.path] = (doc.paths[event.path] || 0) + 1;
        if (event.referrer) {
          doc.referrers[event.referrer] = (doc.referrers[event.referrer] || 0) + 1;
        }
        if (event.ref) {
          totals.refHits += 1;
          doc.refs[event.ref] = (doc.refs[event.ref] || 0) + 1;
        }
        if (event.utmSource) {
          const k = [event.utmSource, event.utmMedium, event.utmCampaign]
            .filter(Boolean)
            .join("_");
          doc.utms[k] = (doc.utms[k] || 0) + 1;
        }
        if (geo.country && geo.country !== "unknown") {
          doc.countries[geo.country] = (doc.countries[geo.country] || 0) + 1;
        }
        if (geo.city && geo.city !== "unknown") {
          doc.cities[geo.city] = (doc.cities[geo.city] || 0) + 1;
        }
        if (event.theme) {
          doc.themes[event.theme] = (doc.themes[event.theme] || 0) + 1;
        }
        if (event.viewport) {
          doc.viewports[event.viewport] = (doc.viewports[event.viewport] || 0) + 1;
        }
      } else if (event.type === "intent_click" && event.action) {
        totals.intentClicks += 1;
        doc.intents[event.action] = (doc.intents[event.action] || 0) + 1;
      } else if (event.type === "scroll_depth" && event.depth) {
        const k = String(event.depth);
        doc.scrollDepths[k] = (doc.scrollDepths[k] || 0) + 1;
      } else if (event.type === "section_dwell" && event.dwellSeconds !== null) {
        doc.dwellSecondsSum += event.dwellSeconds;
        doc.dwellSamples += 1;
      }
    },
    async readTotals() {
      return { ...totals };
    },
    async readDailyDocs(dateKeys) {
      return dateKeys
        .map((dk) => dailyMap.get(dk))
        .filter((d): d is PortfolioDailyDoc => Boolean(d));
    },
  };

  return { store, totals, dailyMap, recordedRaw };
}

describe("public-analytics: CORS & PORTFOLIO_ALLOWED_ORIGINS", () => {
  it("supports comma-separated PORTFOLIO_ALLOWED_ORIGINS env var for custom domains", () => {
    const prev = process.env.PORTFOLIO_ALLOWED_ORIGINS;
    process.env.PORTFOLIO_ALLOWED_ORIGINS =
      "https://example.dev, https://www.custom-portfolio.com/ ";
    try {
      expect(resolveAllowedOrigin("https://example.dev")).toBe(
        "https://example.dev"
      );
      expect(resolveAllowedOrigin("https://www.custom-portfolio.com")).toBe(
        "https://www.custom-portfolio.com"
      );
      expect(resolveAllowedOrigin("https://holy-script.github.io")).toBe(
        "https://holy-script.github.io"
      );
      expect(resolveAllowedOrigin("https://evil.example.org")).toBeNull();

      const mock = createMockRes();
      applyPublicCorsHeaders({ headers: { origin: "https://example.dev" } }, mock.res);
      expect(mock.headers.get("access-control-allow-origin")).toBe(
        "https://example.dev"
      );
    } finally {
      if (prev === undefined) delete process.env.PORTFOLIO_ALLOWED_ORIGINS;
      else process.env.PORTFOLIO_ALLOWED_ORIGINS = prev;
    }
  });

  it("handles OPTIONS preflight cleanly with 204", async () => {
    const mock = createMockRes();
    await publicAnalyticsEventHandler(
      createMockReq("OPTIONS", { origin: "https://holy-script.github.io" }),
      mock.res
    );
    expect(mock.getStatus()).toBe(204);
    expect(mock.headers.get("access-control-allow-origin")).toBe(
      "https://holy-script.github.io"
    );
  });
});

describe("public-analytics: payload validation & size cap", () => {
  it("rejects payloads exceeding 2048 bytes with 413", async () => {
    const mock = createMockRes();
    const oversized = {
      type: "page_view",
      path: "/" + "a".repeat(MAX_EVENT_BODY_BYTES + 100),
    };
    await publicAnalyticsEventHandler(
      createMockReq(
        "POST",
        {
          origin: "https://holy-script.github.io",
          "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
        },
        oversized
      ),
      mock.res,
      { skipFirestore: true }
    );
    expect(mock.getStatus()).toBe(413);
    expect(mock.getJson().ok).toBe(false);
  });

  it("validates event allowlist and fields strictly", () => {
    expect(validateAnalyticsEvent({ type: "hack_event" }).ok).toBe(false);
    expect(
      validateAnalyticsEvent({ type: "scroll_depth", depth: 33 }).ok
    ).toBe(false);
    expect(
      validateAnalyticsEvent({ type: "section_dwell", dwellSeconds: -5 }).ok
    ).toBe(false);
    expect(validateAnalyticsEvent({ type: "intent_click" }).ok).toBe(false);

    const pv = validateAnalyticsEvent({
      type: "page_view",
      path: "/work/qagent?foo=bar",
      referrer: "https://www.github.com/holy-script",
      ref: "resume-pdf",
      utm_source: "linkedin",
      utm_medium: "profile",
      utm_campaign: "dec2026",
      viewport: "1440x900",
      theme: "dark",
    });
    expect(pv.ok).toBe(true);
    if (pv.ok) {
      expect(pv.event.path).toBe("/work/qagent");
      expect(pv.event.referrer).toBe("github_com");
      expect(pv.event.ref).toBe("resume-pdf");
    }
  });

  it("accepts holyscript/lib/analytics.ts payload aliases across all 4 event types", () => {
    const pv = validateAnalyticsEvent({
      type: "page_view",
      route: "/work/qagent",
      referrerHost: "www.linkedin.com",
      refTag: "resume-pdf",
      readerLens: "recruiter",
      theme: "light",
      viewport: "1280x800",
    });
    expect(pv.ok).toBe(true);
    if (pv.ok) {
      expect(pv.event.type).toBe("page_view");
      expect(pv.event.path).toBe("/work/qagent");
      expect(pv.event.referrer).toBe("linkedin_com");
      expect(pv.event.ref).toBe("resume-pdf");
      expect(pv.event.readerLens).toBe("recruiter");
    }

    const dwell = validateAnalyticsEvent({
      type: "section_dwell",
      route: "/work/qagent",
      dwellSeconds: 42,
    });
    expect(dwell.ok).toBe(true);
    if (dwell.ok) {
      expect(dwell.event.path).toBe("/work/qagent");
      expect(dwell.event.dwellSeconds).toBe(42);
    }

    const scroll = validateAnalyticsEvent({
      type: "scroll_depth",
      route: "/work/qagent",
      scrollDepth: 75,
    });
    expect(scroll.ok).toBe(true);
    if (scroll.ok) {
      expect(scroll.event.path).toBe("/work/qagent");
      expect(scroll.event.depth).toBe(75);
    }

    const intent = validateAnalyticsEvent({
      type: "intent",
      route: "/resume",
      action: "resume_download",
      refTag: "outreach-email",
    });
    expect(intent.ok).toBe(true);
    if (intent.ok) {
      expect(intent.event.type).toBe("intent_click");
      expect(intent.event.path).toBe("/resume");
      expect(intent.event.action).toBe("resume_download");
      expect(intent.event.ref).toBe("outreach-email");
    }
  });
});

describe("public-analytics: bot filtering & privacy", () => {
  beforeEach(() => {
    resetPortfolioAnalyticsState();
  });

  it("filters empty, crawler, headless, curl, and playwright user-agents", () => {
    expect(isBotUserAgent("")).toBe(true);
    expect(isBotUserAgent(undefined)).toBe(true);
    expect(isBotUserAgent("Googlebot/2.1")).toBe(true);
    expect(isBotUserAgent("HeadlessChrome/120.0")).toBe(true);
    expect(isBotUserAgent("curl/8.4.0")).toBe(true);
    expect(isBotUserAgent("Playwright/1.40")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(
      false
    );
  });

  it("returns 204 without writing to store for bot requests", async () => {
    const mem = createInMemoryStore();
    const res = await processPortfolioAnalyticsEvent(
      { type: "page_view", path: "/" },
      { ip: "198.51.100.1", userAgent: "curl/8.4.0" },
      { store: mem.store }
    );
    expect(res.statusCode).toBe(204);
    expect(res.filteredBot).toBe(true);
    expect(mem.recordedRaw.length).toBe(0);
    expect(mem.totals.pageViews).toBe(0);
  });

  it("never stores raw IP address or full User-Agent in rollup docs", async () => {
    const mem = createInMemoryStore();
    const rawIp = "203.0.113.199";
    const rawUa = "Mozilla/5.0 SecretCustomBrowser/99.1";

    await processPortfolioAnalyticsEvent(
      { type: "page_view", path: "/", ref: "outreach" },
      {
        ip: rawIp,
        userAgent: rawUa,
        headers: {
          "x-vercel-ip-country": "IN",
          "x-vercel-ip-city": "Bengaluru",
        },
      },
      {
        store: mem.store,
        now: new Date("2026-12-28T09:00:00Z"),
        dailySalt: "test-salt",
      }
    );

    const serialized = JSON.stringify({
      totals: mem.totals,
      daily: Array.from(mem.dailyMap.values()),
      recorded: mem.recordedRaw,
    });
    expect(serialized).not.toContain(rawIp);
    expect(serialized).not.toContain(rawUa);

    const hashA = computeVisitorHash(rawIp, rawUa, "2026-12-28", "salt-a");
    const hashB = computeVisitorHash(rawIp, rawUa, "2026-12-29", "salt-b");
    expect(hashA).not.toBe(hashB);
    expect(hashA.length).toBe(32);

    const geo = extractGeoFromHeaders({
      "x-vercel-ip-country": "US",
      "x-vercel-ip-country-region": "CA",
      "x-vercel-ip-city": "San%20Francisco",
    });
    expect(geo).toEqual({ country: "US", region: "CA", city: "San Francisco" });
  });
});

describe("public-analytics: rollups, summary & weekly digest", () => {
  beforeEach(() => {
    resetPortfolioAnalyticsState();
  });

  it("aggregates page_view, section_dwell, scroll_depth, and intent_click correctly", async () => {
    const mem = createInMemoryStore();
    const now = new Date("2026-12-28T09:00:00Z"); // 14:30 IST
    const meta = {
      ip: "198.51.100.10",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
      headers: {
        "x-vercel-ip-country": "IN",
        "x-vercel-ip-city": "Mumbai",
      },
    };

    await processPortfolioAnalyticsEvent(
      { type: "page_view", path: "/", referrer: "https://news.ycombinator.com/item", ref: "hn", theme: "light", viewport: "1440x900" },
      meta,
      { store: mem.store, now, dailySalt: "s1" }
    );
    await processPortfolioAnalyticsEvent(
      { type: "page_view", path: "/work/qagent" },
      meta,
      { store: mem.store, now, dailySalt: "s1" }
    );
    await processPortfolioAnalyticsEvent(
      { type: "section_dwell", path: "/work/qagent", dwellSeconds: 90 },
      meta,
      { store: mem.store, now, dailySalt: "s1" }
    );
    await processPortfolioAnalyticsEvent(
      { type: "scroll_depth", path: "/work/qagent", depth: 75 },
      meta,
      { store: mem.store, now, dailySalt: "s1" }
    );
    await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/work/qagent", action: "resume_download" },
      meta,
      { store: mem.store, now, dailySalt: "s1" }
    );

    const summary = await getPortfolioAnalyticsSummary(7, {
      now,
      store: mem.store,
    });
    expect(summary.configured).toBe(true);
    expect(summary.lifetime.pageViews).toBe(2);
    expect(summary.lifetime.uniques).toBe(1);
    expect(summary.lifetime.intentClicks).toBe(1);
    expect(summary.lifetime.refHits).toBe(1);
    expect(summary.views).toBe(2);
    expect(summary.uniques).toBe(1);
    expect(summary.avgDwellSeconds).toBe(90);
    expect(summary.scrollDepthFunnel["75"]).toBe(1);
    expect(summary.topIntentClicks[0]).toEqual({ key: "resume_download", count: 1 });
    expect(summary.refBreakdown[0]).toEqual({ key: "hn", count: 1 });
    expect(summary.topCountries[0]).toEqual({ key: "IN", count: 2 });

    const digest = formatWeeklyPortfolioDigest(summary);
    expect(digest).toContain("Weekly Portfolio Telemetry Digest");
    expect(digest).toContain("<b>Views:</b> 2");
    expect(digest).toContain("resume_download");
    expect(digest).toContain("hn");
  });
});

describe("public-analytics: high-intent Telegram radar", () => {
  beforeEach(() => {
    resetPortfolioAnalyticsState();
  });

  it("alerts on ?ref= landing, enforces 30m per-visitor cooldown, and suppresses during quiet hours", async () => {
    const sent: string[] = [];
    const sendTelegram = async ({ text }: { text: string }) => {
      sent.push(text);
      return true;
    };
    const dayTime = new Date("2026-12-28T09:00:00Z"); // 14:30 IST
    const quietTime = new Date("2026-12-28T18:30:00Z"); // 00:00 IST

    // 1. ?ref= landing triggers alert
    const first = await processPortfolioAnalyticsEvent(
      { type: "page_view", path: "/", ref: "resume-pdf" },
      { ip: "198.51.100.20", userAgent: "Mozilla/5.0 Chrome" },
      {
        now: dayTime,
        telegramBotToken: "tok",
        telegramChatId: "123",
        sendTelegram,
        skipFirestore: true,
        dailySalt: "radar",
      }
    );
    expect(first.alertSent).toBe(true);
    expect(first.alertReason).toBe("ref=resume-pdf");
    expect(sent.length).toBe(1);

    // 2. Subsequent resume_download within 30m is rate-limited
    const second = await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/resume", action: "resume_download" },
      { ip: "198.51.100.20", userAgent: "Mozilla/5.0 Chrome" },
      {
        now: new Date(dayTime.getTime() + 5 * 60 * 1000),
        telegramBotToken: "tok",
        telegramChatId: "123",
        sendTelegram,
        skipFirestore: true,
        dailySalt: "radar",
      }
    );
    expect(second.alertSent).toBe(false);
    expect(second.alertSuppressed).toBe("cooldown");
    expect(sent.length).toBe(1);

    // 3. Quiet hours suppress live alerts completely
    const quiet = await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/resume", action: "resume_download" },
      { ip: "198.51.100.21", userAgent: "Mozilla/5.0 Safari" },
      {
        now: quietTime,
        telegramBotToken: "tok",
        telegramChatId: "123",
        sendTelegram,
        skipFirestore: true,
        dailySalt: "radar",
      }
    );
    expect(quiet.alertSent).toBe(false);
    expect(quiet.alertSuppressed).toBe("quiet_hours");
    expect(sent.length).toBe(1);
  });

  it("alerts when a visitor reaches >= 3 intent clicks in a session", async () => {
    const sent: string[] = [];
    const sendTelegram = async ({ text }: { text: string }) => {
      sent.push(text);
      return true;
    };
    const now = new Date("2026-12-28T09:00:00Z"); // 14:30 IST
    const meta = { ip: "198.51.100.30", userAgent: "Mozilla/5.0 Firefox" };
    const deps = {
      now,
      telegramBotToken: "tok",
      telegramChatId: "123",
      sendTelegram,
      skipFirestore: true,
      dailySalt: "radar3",
    };

    const r1 = await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/", action: "github_click" },
      meta,
      deps
    );
    const r2 = await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/", action: "linkedin_click" },
      meta,
      deps
    );
    const r3 = await processPortfolioAnalyticsEvent(
      { type: "intent_click", path: "/", action: "case_study_open" },
      meta,
      deps
    );

    expect(r1.alertSent).toBe(false);
    expect(r2.alertSent).toBe(false);
    expect(r3.alertSent).toBe(true);
    expect(r3.alertReason).toBe("3_intent_clicks");
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain("3_intent_clicks");
  });
});

describe("public-contact: sessionContext enrichment", () => {
  beforeEach(() => {
    resetInMemoryRateLimits();
  });

  it("sanitizes sessionContext and bounds pathHistory to 5 entries", () => {
    const ctx = sanitizeSessionContext({
      refTag: "resume-pdf",
      dwellSeconds: 94.7,
      pathHistory: ["/", "/work/qagent", "/about", "/notes", "/contact", "/extra"],
    });
    expect(ctx).toEqual({
      refTag: "resume-pdf",
      dwellSeconds: 94,
      pathHistory: ["/", "/work/qagent", "/about", "/notes", "/contact"],
    });
    expect(formatSessionContextLine(ctx)).toBe(
      "ref=resume-pdf · 94s · / -> /work/qagent -> /about -> /notes -> /contact"
    );
  });

  it("includes Context line in Telegram notification when provided", async () => {
    let captured = "";
    const res = await handlePublicContactSubmission(
      {
        name: "Recruiter",
        contact: "recruiter@company.com",
        topic: "Hiring",
        message: "Saw your portfolio and would love to talk.",
        sessionContext: {
          refTag: "resume-pdf",
          dwellSeconds: 94,
          pathHistory: ["/", "/work/qagent", "/contact"],
        },
      },
      "198.51.100.88",
      {
        now: new Date("2026-12-28T09:00:00Z"),
        useFirestoreRateLimit: false,
        telegramBotToken: "tok",
        telegramChatId: "123",
        sendTelegram: async ({ text }) => {
          captured = text;
          return true;
        },
      }
    );
    expect(res.statusCode).toBe(200);
    expect(captured).toContain(
      "<b>Context:</b> ref=resume-pdf · 94s · / -&gt; /work/qagent -&gt; /contact"
    );
  });
});
