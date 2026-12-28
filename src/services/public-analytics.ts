import crypto from "crypto";
import type { IncomingMessage, ServerResponse } from "http";
import {
  applyPublicCorsHeaders,
  defaultSendTelegram,
  escapeHtml,
  extractClientIp,
  getLocalClock,
  isWithinQuietHours,
} from "./public-contact.js";

export const PORTFOLIO_ANALYTICS_COLLECTION = "portfolio_analytics";
export const PORTFOLIO_ANALYTICS_TOTALS_DOC = "totals";
export const MAX_EVENT_BODY_BYTES = 2048;
export const ALERT_COOLDOWN_MS = 30 * 60 * 1000; // 30 min per visitor hash
export const INTENT_CLICK_ALERT_THRESHOLD = 3;
export const DEFAULT_PORTFOLIO_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_PORTFOLIO_QUIET_HOURS = "23:00-08:00";

const MAX_IN_MEMORY_UNIQUES_PER_DAY = 25_000;
const MAX_IN_MEMORY_SESSIONS = 10_000;

export const ALLOWED_EVENT_TYPES = [
  "page_view",
  "section_dwell",
  "scroll_depth",
  "intent_click",
] as const;

export type PortfolioEventType = (typeof ALLOWED_EVENT_TYPES)[number];

export const ALLOWED_SCROLL_DEPTHS = [25, 50, 75, 100] as const;
export type AllowedScrollDepth = (typeof ALLOWED_SCROLL_DEPTHS)[number];

const BOT_UA_RE =
  /(bot|crawler|spider|headless|playwright|puppeteer|lighthouse|curl|wget)/i;

export interface SanitizedPortfolioEvent {
  type: PortfolioEventType;
  path: string;
  referrer: string | null;
  ref: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  action: string | null;
  viewport: string | null;
  theme: string | null;
  readerLens: string | null;
  dwellSeconds: number | null;
  depth: AllowedScrollDepth | null;
}

export interface PortfolioGeo {
  country: string;
  region: string;
  city: string;
}

export interface PortfolioRollupStore {
  recordEvent(params: {
    istDate: string;
    event: SanitizedPortfolioEvent;
    geo: PortfolioGeo;
    isUniqueToday: boolean;
    nowIso: string;
  }): Promise<void>;
  readTotals(): Promise<PortfolioTotalsDoc | null>;
  readDailyDocs(dateKeys: string[]): Promise<PortfolioDailyDoc[]>;
}

export interface PortfolioTotalsDoc {
  pageViews: number;
  uniques: number;
  intentClicks: number;
  refHits: number;
  updatedAt: string | null;
}

export interface PortfolioDailyDoc {
  date: string;
  pageViews: number;
  uniques: number;
  paths: Record<string, number>;
  referrers: Record<string, number>;
  refs: Record<string, number>;
  utms: Record<string, number>;
  countries: Record<string, number>;
  cities: Record<string, number>;
  intents: Record<string, number>;
  scrollDepths: Record<string, number>;
  dwellSecondsSum: number;
  dwellSamples: number;
  themes: Record<string, number>;
  viewports: Record<string, number>;
}

export interface PortfolioAnalyticsDeps {
  now?: Date;
  quietHours?: string;
  timezone?: string;
  dailySalt?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  sendTelegram?: (payload: {
    botToken: string;
    chatId: string;
    text: string;
  }) => Promise<boolean>;
  store?: PortfolioRollupStore;
  skipFirestore?: boolean;
}

export interface PortfolioEventOutcome {
  statusCode: number;
  filteredBot?: boolean;
  alertSent?: boolean;
  alertReason?: string | null;
  alertSuppressed?: "quiet_hours" | "cooldown" | "no_credentials" | null;
  visitorHash?: string;
  error?: string;
}

export interface PortfolioMetricCount {
  key: string;
  count: number;
}

export interface PortfolioPeriodSummary {
  days: number;
  pageViews: number;
  uniques: number;
  intentClicks: number;
  refHits: number;
  avgDwellSeconds: number;
  topPages: PortfolioMetricCount[];
  topCountries: PortfolioMetricCount[];
  topCities: PortfolioMetricCount[];
  topReferrers: PortfolioMetricCount[];
  refBreakdown: PortfolioMetricCount[];
  scrollDepthFunnel: Record<"25" | "50" | "75" | "100", number>;
  topIntentClicks: PortfolioMetricCount[];
}

export interface PortfolioAnalyticsSummary {
  configured: boolean;
  generatedAt: string;
  days: number;
  lifetime: PortfolioTotalsDoc;
  period: PortfolioPeriodSummary;
  rolling7d: PortfolioPeriodSummary;
  rolling30d: PortfolioPeriodSummary;
  // Convenience top-level aliases matching requested window
  views: number;
  uniques: number;
  avgDwellSeconds: number;
  topPages: PortfolioMetricCount[];
  topCountries: PortfolioMetricCount[];
  topCities: PortfolioMetricCount[];
  topReferrers: PortfolioMetricCount[];
  refBreakdown: PortfolioMetricCount[];
  scrollDepthFunnel: Record<"25" | "50" | "75" | "100", number>;
  topIntentClicks: PortfolioMetricCount[];
}

// --- In-memory privacy-safe deduplication & rate-limiting state ---
let cachedDailySalt: { date: string; salt: string } | null = null;
const dailyUniquesByDate = new Map<string, Set<string>>();
const intentClicksByVisitor = new Map<string, number>();
const lastAlertAtByVisitor = new Map<string, number>();

export function resetPortfolioAnalyticsState(): void {
  cachedDailySalt = null;
  dailyUniquesByDate.clear();
  intentClicksByVisitor.clear();
  lastAlertAtByVisitor.clear();
}

export function getIstDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_PORTFOLIO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function getDailySalt(istDate: string, overrideSalt?: string): string {
  if (overrideSalt) return overrideSalt;
  if (process.env.PORTFOLIO_ANALYTICS_SALT) {
    return `${process.env.PORTFOLIO_ANALYTICS_SALT}:${istDate}`;
  }
  if (!cachedDailySalt || cachedDailySalt.date !== istDate) {
    cachedDailySalt = {
      date: istDate,
      salt: crypto.randomBytes(16).toString("hex"),
    };
  }
  return cachedDailySalt.salt;
}

export function computeVisitorHash(
  ip: string,
  userAgent: string,
  istDate: string,
  dailySalt?: string
): string {
  const normalizedIp = (ip || "unknown").trim() || "unknown";
  const normalizedUa = (userAgent || "").trim();
  const salt = getDailySalt(istDate, dailySalt);
  return crypto
    .createHash("sha256")
    .update(`${normalizedIp}|${normalizedUa}|${istDate}|${salt}`)
    .digest("hex")
    .slice(0, 32);
}

function markAndCheckUniqueVisitor(istDate: string, visitorHash: string): boolean {
  // Keep only the current date + at most 1 prior date to bound RAM
  if (dailyUniquesByDate.size > 2) {
    for (const key of dailyUniquesByDate.keys()) {
      if (key !== istDate) {
        dailyUniquesByDate.delete(key);
        if (dailyUniquesByDate.size <= 2) break;
      }
    }
  }

  let bucket = dailyUniquesByDate.get(istDate);
  if (!bucket) {
    bucket = new Set<string>();
    dailyUniquesByDate.set(istDate, bucket);
  }
  if (bucket.has(visitorHash)) {
    return false;
  }
  if (bucket.size < MAX_IN_MEMORY_UNIQUES_PER_DAY) {
    bucket.add(visitorHash);
  }
  return true;
}

function incrementSessionIntentClicks(visitorHash: string): number {
  if (intentClicksByVisitor.size > MAX_IN_MEMORY_SESSIONS) {
    const oldestKey = intentClicksByVisitor.keys().next().value;
    if (oldestKey) intentClicksByVisitor.delete(oldestKey);
  }
  const next = (intentClicksByVisitor.get(visitorHash) ?? 0) + 1;
  intentClicksByVisitor.set(visitorHash, next);
  return next;
}

function canSendAlertForVisitor(visitorHash: string, nowMs: number): boolean {
  if (lastAlertAtByVisitor.size > MAX_IN_MEMORY_SESSIONS) {
    const oldestKey = lastAlertAtByVisitor.keys().next().value;
    if (oldestKey) lastAlertAtByVisitor.delete(oldestKey);
  }
  const last = lastAlertAtByVisitor.get(visitorHash);
  if (typeof last === "number" && nowMs - last < ALERT_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export function isBotUserAgent(userAgent?: string | string[] | null): boolean {
  const raw = Array.isArray(userAgent) ? userAgent[0] : userAgent;
  if (!raw || typeof raw !== "string" || !raw.trim()) return true;
  return BOT_UA_RE.test(raw);
}

function safeDecodeHeader(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || typeof raw !== "string") return "unknown";
  const trimmed = raw.trim();
  if (!trimmed) return "unknown";
  try {
    return sanitizeMapKey(decodeURIComponent(trimmed), 48, false) || "unknown";
  } catch {
    return sanitizeMapKey(trimmed, 48, false) || "unknown";
  }
}

export function extractGeoFromHeaders(
  headers: Record<string, string | string[] | undefined>
): PortfolioGeo {
  return {
    country: safeDecodeHeader(headers["x-vercel-ip-country"]),
    region: safeDecodeHeader(headers["x-vercel-ip-country-region"]),
    city: safeDecodeHeader(headers["x-vercel-ip-city"]),
  };
}

/**
 * Produces a bounded, Firestore-safe map key (strips dots, brackets, tildes,
 * asterisks, backticks, control chars). Keeps slashes when `allowSlash` is true
 * (used for route paths stored as nested object keys via `set(..., { merge: true })`).
 */
export function sanitizeMapKey(
  raw: unknown,
  maxLen = 64,
  allowSlash = false
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let cleaned = trimmed.replace(/[\x00-\x1f\x7f]/g, "");
  cleaned = allowSlash
    ? cleaned.replace(/[.~$[\]*`?#&=%\\]+/g, "_")
    : cleaned.replace(/[./~$[\]*`?#&=%\\]+/g, "_");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen);
  }
  return cleaned || null;
}

function sanitizePath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "/";
  let pathname = raw.trim().split("?")[0]?.split("#")[0] ?? "/";
  if (!pathname.startsWith("/")) {
    pathname = `/${pathname}`;
  }
  const safe = sanitizeMapKey(pathname, 80, true) ?? "/";
  return safe.startsWith("/") ? safe : `/${safe}`;
}

function sanitizeReferrerHostname(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  let host = trimmed;
  if (trimmed.includes("://")) {
    try {
      host = new URL(trimmed).hostname;
    } catch {
      return null;
    }
  } else {
    host = trimmed.split("/")[0] ?? trimmed;
  }
  host = host.toLowerCase().replace(/^www\./, "");
  return sanitizeMapKey(host, 64, false);
}

export function validateAnalyticsEvent(
  raw: unknown
): { ok: true; event: SanitizedPortfolioEvent } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid JSON payload." };
  }

  const obj = raw as Record<string, unknown>;
  const rawType = typeof obj.type === "string" ? obj.type.trim() : "";
  const normalizedType = rawType === "intent" ? "intent_click" : rawType;
  if (!ALLOWED_EVENT_TYPES.includes(normalizedType as PortfolioEventType)) {
    return {
      ok: false,
      error: `Event type must be one of: ${ALLOWED_EVENT_TYPES.join(", ")}.`,
    };
  }
  const type = normalizedType as PortfolioEventType;

  let depth: AllowedScrollDepth | null = null;
  if (type === "scroll_depth") {
    const n = Number(obj.depth ?? obj.scrollDepth);
    if (!ALLOWED_SCROLL_DEPTHS.includes(n as AllowedScrollDepth)) {
      return {
        ok: false,
        error: `Scroll depth must be one of: ${ALLOWED_SCROLL_DEPTHS.join(", ")}.`,
      };
    }
    depth = n as AllowedScrollDepth;
  }

  let dwellSeconds: number | null = null;
  if (type === "section_dwell") {
    const n = Number(obj.dwellSeconds ?? obj.seconds);
    if (!Number.isFinite(n) || n < 0) {
      return {
        ok: false,
        error: "dwellSeconds must be a non-negative number.",
      };
    }
    dwellSeconds = Math.round(Math.min(3600, n));
  }

  const action =
    typeof obj.action === "string" ? sanitizeMapKey(obj.action, 48, false) : null;
  if (type === "intent_click" && !action) {
    return {
      ok: false,
      error: "intent_click requires a non-empty action string.",
    };
  }

  const utmSource = sanitizeMapKey(obj.utm_source ?? obj.utmSource, 32, false);
  const utmMedium = sanitizeMapKey(obj.utm_medium ?? obj.utmMedium, 32, false);
  const utmCampaign = sanitizeMapKey(obj.utm_campaign ?? obj.utmCampaign, 40, false);

  return {
    ok: true,
    event: {
      type,
      path: sanitizePath(obj.path ?? obj.route),
      referrer: sanitizeReferrerHostname(obj.referrer ?? obj.referrerHost),
      ref: sanitizeMapKey(obj.ref ?? obj.refTag, 48, false),
      utmSource,
      utmMedium,
      utmCampaign,
      action,
      viewport: sanitizeMapKey(obj.viewport, 24, false),
      theme: sanitizeMapKey(obj.theme, 24, false),
      readerLens: sanitizeMapKey(obj.readerLens, 24, false),
      dwellSeconds,
      depth,
    },
  };
}

function isFirestoreConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
      (process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
        process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
  );
}

function createFirestoreStore(): PortfolioRollupStore {
  return {
    async recordEvent({ istDate, event, geo, isUniqueToday, nowIso }) {
      const { db } = await import("../db/firestore.js");
      const { FieldValue } = await import("firebase-admin/firestore");
      const inc = (n = 1) => FieldValue.increment(n);

      const totalsRef = db
        .collection(PORTFOLIO_ANALYTICS_COLLECTION)
        .doc(PORTFOLIO_ANALYTICS_TOTALS_DOC);
      const dailyRef = db
        .collection(PORTFOLIO_ANALYTICS_COLLECTION)
        .doc(`daily_${istDate}`);

      const totalsPatch: Record<string, unknown> = {
        updatedAt: nowIso,
      };
      const dailyPatch: Record<string, unknown> = {
        date: istDate,
        updatedAt: nowIso,
      };

      if (isUniqueToday) {
        totalsPatch.uniques = inc(1);
        dailyPatch.uniques = inc(1);
      }

      if (event.type === "page_view") {
        totalsPatch.pageViews = inc(1);
        dailyPatch.pageViews = inc(1);
        dailyPatch.paths = { [event.path]: inc(1) };

        if (event.referrer) {
          dailyPatch.referrers = { [event.referrer]: inc(1) };
        }
        if (event.ref) {
          totalsPatch.refHits = inc(1);
          dailyPatch.refs = { [event.ref]: inc(1) };
        }
        if (event.utmSource) {
          const utmKey = sanitizeMapKey(
            [event.utmSource, event.utmMedium, event.utmCampaign]
              .filter(Boolean)
              .join("_"),
            64,
            false
          );
          if (utmKey) {
            dailyPatch.utms = { [utmKey]: inc(1) };
          }
        }
        if (geo.country && geo.country !== "unknown") {
          dailyPatch.countries = { [geo.country]: inc(1) };
        }
        if (geo.city && geo.city !== "unknown") {
          dailyPatch.cities = { [geo.city]: inc(1) };
        }
        if (event.theme) {
          dailyPatch.themes = { [event.theme]: inc(1) };
        }
        if (event.viewport) {
          dailyPatch.viewports = { [event.viewport]: inc(1) };
        }
      } else if (event.type === "intent_click" && event.action) {
        totalsPatch.intentClicks = inc(1);
        dailyPatch.intents = { [event.action]: inc(1) };
      } else if (event.type === "scroll_depth" && event.depth) {
        dailyPatch.scrollDepths = { [String(event.depth)]: inc(1) };
      } else if (event.type === "section_dwell" && event.dwellSeconds !== null) {
        dailyPatch.dwellSecondsSum = inc(event.dwellSeconds);
        dailyPatch.dwellSamples = inc(1);
      }

      const writes: Promise<unknown>[] = [dailyRef.set(dailyPatch, { merge: true })];
      // Totals only needs a write when a lifetime counter changed (keeps Spark writes minimal: 1-2 per event)
      if (Object.keys(totalsPatch).length > 1) {
        writes.push(totalsRef.set(totalsPatch, { merge: true }));
      }
      await Promise.all(writes);
    },

    async readTotals() {
      const { db } = await import("../db/firestore.js");
      const snap = await db
        .collection(PORTFOLIO_ANALYTICS_COLLECTION)
        .doc(PORTFOLIO_ANALYTICS_TOTALS_DOC)
        .get();
      if (!snap.exists) return null;
      const d = snap.data() || {};
      return {
        pageViews: Number(d.pageViews || 0),
        uniques: Number(d.uniques || 0),
        intentClicks: Number(d.intentClicks || 0),
        refHits: Number(d.refHits || 0),
        updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : null,
      };
    },

    async readDailyDocs(dateKeys) {
      if (dateKeys.length === 0) return [];
      const { db } = await import("../db/firestore.js");
      const refs = dateKeys.map((dk) =>
        db.collection(PORTFOLIO_ANALYTICS_COLLECTION).doc(`daily_${dk}`)
      );
      const snaps = await db.getAll(...refs);
      const docs: PortfolioDailyDoc[] = [];
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const d = snap.data() || {};
        docs.push(normalizeDailyDoc(d));
      }
      return docs;
    },
  };
}

function toCountMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

function normalizeDailyDoc(d: Record<string, unknown>): PortfolioDailyDoc {
  return {
    date: typeof d.date === "string" ? d.date : "",
    pageViews: Number(d.pageViews || 0),
    uniques: Number(d.uniques || 0),
    paths: toCountMap(d.paths),
    referrers: toCountMap(d.referrers),
    refs: toCountMap(d.refs),
    utms: toCountMap(d.utms),
    countries: toCountMap(d.countries),
    cities: toCountMap(d.cities),
    intents: toCountMap(d.intents),
    scrollDepths: toCountMap(d.scrollDepths),
    dwellSecondsSum: Number(d.dwellSecondsSum || 0),
    dwellSamples: Number(d.dwellSamples || 0),
    themes: toCountMap(d.themes),
    viewports: toCountMap(d.viewports),
  };
}

function detectHighIntentReason(
  event: SanitizedPortfolioEvent,
  sessionIntentClicks: number
): string | null {
  if (event.type === "page_view" && event.ref) {
    return `ref=${event.ref}`;
  }
  if (event.type === "intent_click" && event.action === "resume_download") {
    return "resume_download";
  }
  if (
    event.type === "intent_click" &&
    sessionIntentClicks >= INTENT_CLICK_ALERT_THRESHOLD
  ) {
    return `${sessionIntentClicks}_intent_clicks`;
  }
  return null;
}

export async function processPortfolioAnalyticsEvent(
  rawPayload: unknown,
  meta: {
    ip: string;
    userAgent?: string | string[] | null;
    headers?: Record<string, string | string[] | undefined>;
  },
  deps: PortfolioAnalyticsDeps = {}
): Promise<PortfolioEventOutcome> {
  if (isBotUserAgent(meta.userAgent)) {
    return { statusCode: 204, filteredBot: true };
  }

  const validated = validateAnalyticsEvent(rawPayload);
  if (!validated.ok) {
    return { statusCode: 400, error: validated.error };
  }

  const now = deps.now ?? new Date();
  const timezone = deps.timezone ?? process.env.TIMEZONE ?? DEFAULT_PORTFOLIO_TIMEZONE;
  const quietHours =
    deps.quietHours ?? process.env.QUIET_HOURS ?? DEFAULT_PORTFOLIO_QUIET_HOURS;
  const istDate = getIstDateKey(now);
  const rawUa = Array.isArray(meta.userAgent)
    ? meta.userAgent[0] ?? ""
    : meta.userAgent ?? "";
  const visitorHash = computeVisitorHash(meta.ip, rawUa, istDate, deps.dailySalt);
  const isUniqueToday = markAndCheckUniqueVisitor(istDate, visitorHash);
  const geo = extractGeoFromHeaders(meta.headers ?? {});
  const event = validated.event;

  const store =
    deps.store ??
    (!deps.skipFirestore && isFirestoreConfigured() ? createFirestoreStore() : null);

  if (store) {
    try {
      await store.recordEvent({
        istDate,
        event,
        geo,
        isUniqueToday,
        nowIso: now.toISOString(),
      });
    } catch {
      // Non-fatal: keep telemetry ingestion resilient and fast
    }
  }

  const sessionClicks =
    event.type === "intent_click"
      ? incrementSessionIntentClicks(visitorHash)
      : intentClicksByVisitor.get(visitorHash) ?? 0;

  const alertReason = detectHighIntentReason(event, sessionClicks);
  if (!alertReason) {
    return { statusCode: 204, alertSent: false, alertReason: null, visitorHash };
  }

  const clock = getLocalClock(now, timezone);
  if (isWithinQuietHours(clock.hour * 60 + clock.minute, quietHours)) {
    return {
      statusCode: 204,
      alertSent: false,
      alertReason,
      alertSuppressed: "quiet_hours",
      visitorHash,
    };
  }

  if (!canSendAlertForVisitor(visitorHash, now.getTime())) {
    return {
      statusCode: 204,
      alertSent: false,
      alertReason,
      alertSuppressed: "cooldown",
      visitorHash,
    };
  }

  const botToken = deps.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId =
    deps.telegramChatId ??
    process.env.TELEGRAM_CHAT_ID ??
    process.env.TELEGRAM_USER_ID;

  if (!botToken || !chatId) {
    return {
      statusCode: 204,
      alertSent: false,
      alertReason,
      alertSuppressed: "no_credentials",
      visitorHash,
    };
  }

  const geoLabel = [geo.city, geo.country]
    .filter((x) => x && x !== "unknown")
    .join(", ");
  const textLines = [
    `📡 <b>Portfolio Lead Radar</b>`,
    ``,
    `<b>Signal:</b> ${escapeHtml(alertReason)}`,
    `<b>Path:</b> ${escapeHtml(event.path)}`,
  ];
  if (geoLabel) textLines.push(`<b>Location:</b> ${escapeHtml(geoLabel)}`);
  if (event.referrer) textLines.push(`<b>Referrer:</b> ${escapeHtml(event.referrer)}`);
  if (event.ref) textLines.push(`<b>Ref Tag:</b> ${escapeHtml(event.ref)}`);
  if (event.action) textLines.push(`<b>Action:</b> ${escapeHtml(event.action)}`);
  textLines.push(`<b>Time:</b> ${escapeHtml(clock.formatted)}`);

  const sendFn = deps.sendTelegram ?? defaultSendTelegram;
  let sent = false;
  try {
    sent = await sendFn({
      botToken,
      chatId,
      text: textLines.join("\n"),
    });
  } catch {
    sent = false;
  }

  if (sent) {
    lastAlertAtByVisitor.set(visitorHash, now.getTime());
  }

  return {
    statusCode: 204,
    alertSent: sent,
    alertReason,
    alertSuppressed: null,
    visitorHash,
  };
}

function readBoundedJsonBody(
  req: IncomingMessage,
  maxBytes: number
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; statusCode: number; error: string }
> {
  const preParsed = (req as { body?: unknown }).body;
  if (preParsed !== undefined && preParsed !== null) {
    const serialized =
      typeof preParsed === "string" ? preParsed : JSON.stringify(preParsed);
    if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
      return Promise.resolve({
        ok: false,
        statusCode: 413,
        error: "Payload too large.",
      });
    }
    if (typeof preParsed === "object") {
      return Promise.resolve({ ok: true, data: preParsed });
    }
    if (typeof preParsed === "string") {
      try {
        return Promise.resolve({ ok: true, data: JSON.parse(preParsed) });
      } catch {
        return Promise.resolve({
          ok: false,
          statusCode: 400,
          error: "Invalid JSON payload.",
        });
      }
    }
    return Promise.resolve({
      ok: false,
      statusCode: 400,
      error: "Invalid JSON payload.",
    });
  }

  return new Promise((resolve) => {
    let raw = "";
    let exceeded = false;

    req.on("data", (chunk: Buffer | string) => {
      if (exceeded) return;
      raw += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (Buffer.byteLength(raw, "utf8") > maxBytes) {
        exceeded = true;
        resolve({ ok: false, statusCode: 413, error: "Payload too large." });
      }
    });

    req.on("end", () => {
      if (exceeded) return;
      if (!raw.trim()) {
        resolve({ ok: false, statusCode: 400, error: "Empty request body." });
        return;
      }
      try {
        resolve({ ok: true, data: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, statusCode: 400, error: "Invalid JSON payload." });
      }
    });

    req.on("error", () => {
      if (!exceeded) {
        resolve({
          ok: false,
          statusCode: 400,
          error: "Failed to read request body.",
        });
      }
    });
  });
}

export async function publicAnalyticsEventHandler(
  req: IncomingMessage & {
    method?: string;
    headers: Record<string, string | string[] | undefined>;
  },
  res: ServerResponse,
  deps: PortfolioAnalyticsDeps = {}
): Promise<void> {
  applyPublicCorsHeaders(req, res);
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "Method Not Allowed" }));
    return;
  }

  // Fast-path: ignore bots/headless before body parsing
  if (isBotUserAgent(req.headers["user-agent"])) {
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsed = await readBoundedJsonBody(req, MAX_EVENT_BODY_BYTES);
  if (!parsed.ok) {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = parsed.statusCode;
    res.end(JSON.stringify({ ok: false, error: parsed.error }));
    return;
  }

  const ip = extractClientIp(req);
  const outcome = await processPortfolioAnalyticsEvent(
    parsed.data,
    {
      ip,
      userAgent: req.headers["user-agent"],
      headers: req.headers,
    },
    deps
  );

  if (outcome.statusCode === 204) {
    res.statusCode = 204;
    res.end();
    return;
  }

  res.setHeader("Content-Type", "application/json");
  res.statusCode = outcome.statusCode;
  res.end(JSON.stringify({ ok: false, error: outcome.error || "Bad Request" }));
}

// --- Aggregation & Weekly Digest ---

function buildDateKeys(now: Date, days: number): string[] {
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const keys: string[] = [];
  for (let i = 0; i < safeDays; i++) {
    keys.push(getIstDateKey(new Date(now.getTime() - i * 86_400_000)));
  }
  return keys;
}

function mergeCountMap(target: Record<string, number>, source: Record<string, number>) {
  for (const [k, v] of Object.entries(source)) {
    target[k] = (target[k] || 0) + v;
  }
}

function topEntries(map: Record<string, number>, limit = 8): PortfolioMetricCount[] {
  return Object.entries(map)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

function aggregateDailyDocs(
  docs: PortfolioDailyDoc[],
  days: number
): PortfolioPeriodSummary {
  let pageViews = 0;
  let uniques = 0;
  let intentClicks = 0;
  let refHits = 0;
  let dwellSum = 0;
  let dwellSamples = 0;

  const paths: Record<string, number> = {};
  const referrers: Record<string, number> = {};
  const refs: Record<string, number> = {};
  const countries: Record<string, number> = {};
  const cities: Record<string, number> = {};
  const intents: Record<string, number> = {};
  const scrollDepths: Record<"25" | "50" | "75" | "100", number> = {
    "25": 0,
    "50": 0,
    "75": 0,
    "100": 0,
  };

  for (const doc of docs) {
    pageViews += doc.pageViews;
    uniques += doc.uniques;
    dwellSum += doc.dwellSecondsSum;
    dwellSamples += doc.dwellSamples;

    mergeCountMap(paths, doc.paths);
    mergeCountMap(referrers, doc.referrers);
    mergeCountMap(refs, doc.refs);
    mergeCountMap(countries, doc.countries);
    mergeCountMap(cities, doc.cities);
    mergeCountMap(intents, doc.intents);

    for (const c of Object.values(doc.intents)) intentClicks += c;
    for (const c of Object.values(doc.refs)) refHits += c;

    scrollDepths["25"] += doc.scrollDepths["25"] || 0;
    scrollDepths["50"] += doc.scrollDepths["50"] || 0;
    scrollDepths["75"] += doc.scrollDepths["75"] || 0;
    scrollDepths["100"] += doc.scrollDepths["100"] || 0;
  }

  return {
    days,
    pageViews,
    uniques,
    intentClicks,
    refHits,
    avgDwellSeconds: dwellSamples > 0 ? Math.round(dwellSum / dwellSamples) : 0,
    topPages: topEntries(paths, 8),
    topCountries: topEntries(countries, 6),
    topCities: topEntries(cities, 6),
    topReferrers: topEntries(referrers, 6),
    refBreakdown: topEntries(refs, 8),
    scrollDepthFunnel: scrollDepths,
    topIntentClicks: topEntries(intents, 8),
  };
}

export async function getPortfolioAnalyticsSummary(
  days = 7,
  deps: { now?: Date; store?: PortfolioRollupStore; skipFirestore?: boolean } = {}
): Promise<PortfolioAnalyticsSummary> {
  const now = deps.now ?? new Date();
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const store =
    deps.store ??
    (!deps.skipFirestore && isFirestoreConfigured() ? createFirestoreStore() : null);

  const emptyTotals: PortfolioTotalsDoc = {
    pageViews: 0,
    uniques: 0,
    intentClicks: 0,
    refHits: 0,
    updatedAt: null,
  };

  if (!store) {
    const empty7 = aggregateDailyDocs([], 7);
    const empty30 = aggregateDailyDocs([], 30);
    const emptyPeriod = aggregateDailyDocs([], safeDays);
    return {
      configured: false,
      generatedAt: now.toISOString(),
      days: safeDays,
      lifetime: emptyTotals,
      period: emptyPeriod,
      rolling7d: empty7,
      rolling30d: empty30,
      views: 0,
      uniques: 0,
      avgDwellSeconds: 0,
      topPages: [],
      topCountries: [],
      topCities: [],
      topReferrers: [],
      refBreakdown: [],
      scrollDepthFunnel: emptyPeriod.scrollDepthFunnel,
      topIntentClicks: [],
    };
  }

  const maxWindow = Math.max(30, safeDays);
  const allDateKeys = buildDateKeys(now, maxWindow);
  const set7 = new Set(allDateKeys.slice(0, 7));
  const set30 = new Set(allDateKeys.slice(0, 30));
  const setPeriod = new Set(allDateKeys.slice(0, safeDays));

  const [totals, allDocs] = await Promise.all([
    store.readTotals().catch(() => null),
    store.readDailyDocs(allDateKeys).catch(() => []),
  ]);

  const docs7 = allDocs.filter((d) => set7.has(d.date));
  const docs30 = allDocs.filter((d) => set30.has(d.date));
  const docsPeriod = allDocs.filter((d) => setPeriod.has(d.date));

  const rolling7d = aggregateDailyDocs(docs7, 7);
  const rolling30d = aggregateDailyDocs(docs30, 30);
  const period = aggregateDailyDocs(docsPeriod, safeDays);

  return {
    configured: true,
    generatedAt: now.toISOString(),
    days: safeDays,
    lifetime: totals ?? emptyTotals,
    period,
    rolling7d,
    rolling30d,
    views: period.pageViews,
    uniques: period.uniques,
    avgDwellSeconds: period.avgDwellSeconds,
    topPages: period.topPages,
    topCountries: period.topCountries,
    topCities: period.topCities,
    topReferrers: period.topReferrers,
    refBreakdown: period.refBreakdown,
    scrollDepthFunnel: period.scrollDepthFunnel,
    topIntentClicks: period.topIntentClicks,
  };
}

export function formatWeeklyPortfolioDigest(
  summary: PortfolioAnalyticsSummary
): string {
  const p = summary.rolling7d;
  const lines = [
    `📊 <b>Weekly Portfolio Telemetry Digest (${p.days}d)</b>`,
    ``,
    `<b>Views:</b> ${p.pageViews} (Lifetime: ${summary.lifetime.pageViews})`,
    `<b>Uniques:</b> ${p.uniques} (Lifetime: ${summary.lifetime.uniques})`,
    `<b>Avg Dwell:</b> ${p.avgDwellSeconds}s`,
    `<b>Intent Clicks:</b> ${p.intentClicks} · <b>Ref Hits:</b> ${p.refHits}`,
    ``,
  ];

  if (p.topPages.length > 0) {
    lines.push(
      `<b>Top Pages:</b> ${p.topPages
        .slice(0, 4)
        .map((x) => `${escapeHtml(x.key)} (${x.count})`)
        .join(", ")}`
    );
  }
  if (p.topCountries.length > 0) {
    lines.push(
      `<b>Countries:</b> ${p.topCountries
        .slice(0, 4)
        .map((x) => `${escapeHtml(x.key)} (${x.count})`)
        .join(", ")}`
    );
  }
  if (p.topReferrers.length > 0) {
    lines.push(
      `<b>Referrers:</b> ${p.topReferrers
        .slice(0, 4)
        .map((x) => `${escapeHtml(x.key)} (${x.count})`)
        .join(", ")}`
    );
  }
  if (p.refBreakdown.length > 0) {
    lines.push(
      `<b>?ref= Tags:</b> ${p.refBreakdown
        .slice(0, 4)
        .map((x) => `${escapeHtml(x.key)} (${x.count})`)
        .join(", ")}`
    );
  }
  const f = p.scrollDepthFunnel;
  lines.push(`<b>Scroll Funnel:</b> 25%:${f["25"]} → 50%:${f["50"]} → 75%:${f["75"]} → 100%:${f["100"]}`);
  if (p.topIntentClicks.length > 0) {
    lines.push(
      `<b>Top Intents:</b> ${p.topIntentClicks
        .slice(0, 4)
        .map((x) => `${escapeHtml(x.key)} (${x.count})`)
        .join(", ")}`
    );
  }

  return lines.join("\n");
}

/**
 * Clean hook for a weekly Sunday Telegram digest.
 * Does NOT register or modify any active QStash schedules automatically.
 */
export async function sendWeeklyPortfolioDigest(
  deps: PortfolioAnalyticsDeps = {}
): Promise<{ ok: boolean; sent: boolean; text: string }> {
  const summary = await getPortfolioAnalyticsSummary(7, deps);
  const text = formatWeeklyPortfolioDigest(summary);

  const botToken = deps.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId =
    deps.telegramChatId ??
    process.env.TELEGRAM_CHAT_ID ??
    process.env.TELEGRAM_USER_ID;

  if (!botToken || !chatId) {
    return { ok: false, sent: false, text };
  }

  const sendFn = deps.sendTelegram ?? defaultSendTelegram;
  try {
    const sent = await sendFn({ botToken, chatId, text });
    return { ok: sent, sent, text };
  } catch {
    return { ok: false, sent: false, text };
  }
}
