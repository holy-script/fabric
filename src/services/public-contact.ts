import crypto from "crypto";
import type { IncomingMessage, ServerResponse } from "http";

export const PUBLIC_CONTACT_TOPICS = [
  "Hiring",
  "Consulting",
  "Collaboration",
  "General",
] as const;

export type PublicContactTopic = (typeof PUBLIC_CONTACT_TOPICS)[number];

export interface PublicAvailabilityResult {
  ok: true;
  status: "online" | "quiet_hours";
  label: "Online · IST" | "Quiet Hours · IST";
  etaText: string;
  istTime: string;
  timezone: string;
}

export interface PublicContactSessionContext {
  refTag?: string;
  dwellSeconds?: number;
  pathHistory?: string[];
}

export interface PublicContactInput {
  name?: unknown;
  contact?: unknown;
  topic?: unknown;
  message?: unknown;
  website?: unknown;
  dryRun?: unknown;
  sessionContext?: unknown;
}

export interface PublicContactResponse {
  statusCode: number;
  body: Record<string, unknown>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
}

export interface PublicContactDeps {
  now?: Date;
  quietHours?: string;
  timezone?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  sendTelegram?: (payload: {
    botToken: string;
    chatId: string;
    text: string;
  }) => Promise<boolean>;
  checkRateLimit?: (ipKey: string, nowMs: number) => Promise<RateLimitResult>;
  useFirestoreRateLimit?: boolean;
}

export const RATE_LIMIT_MAX_SUBMISSIONS = 3;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 60 minutes
export const RATE_LIMIT_COLLECTION = "public_contact_rate_limits";

const ALLOWED_HTTPS_ORIGINS = new Set(["https://holy-script.github.io"]);
const LOCALHOST_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])(:\d{1,5})?$/i;

// In-memory rolling window fallback (keyed by hashed IP)
const inMemoryRateLimits = new Map<string, number[]>();

export function resetInMemoryRateLimits(): void {
  inMemoryRateLimits.clear();
}

function parseEnvAllowedOrigins(rawEnv?: string): Set<string> {
  const result = new Set<string>();
  const source = rawEnv ?? process.env.PORTFOLIO_ALLOWED_ORIGINS ?? "";
  if (!source.trim()) return result;

  for (const part of source.split(",")) {
    const cleaned = part.trim().replace(/\/+$/, "");
    if (!cleaned) continue;
    if (cleaned.startsWith("https://") || LOCALHOST_ORIGIN_RE.test(cleaned)) {
      result.add(cleaned);
    }
  }
  return result;
}

export function resolveAllowedOrigin(
  originHeader?: string | string[] | null,
  extraAllowedOriginsEnv?: string
): string | null {
  const raw = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;

  if (ALLOWED_HTTPS_ORIGINS.has(trimmed)) {
    return trimmed;
  }

  const envOrigins = parseEnvAllowedOrigins(extraAllowedOriginsEnv);
  if (envOrigins.has(trimmed)) {
    return trimmed;
  }

  if (LOCALHOST_ORIGIN_RE.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function applyPublicCorsHeaders(
  req: { headers: Record<string, string | string[] | undefined> },
  res: ServerResponse
): { hasOrigin: boolean; allowedOrigin: string | null } {
  const originHeader = req.headers["origin"];
  const hasOrigin = Boolean(
    Array.isArray(originHeader) ? originHeader[0] : originHeader
  );
  const allowedOrigin = resolveAllowedOrigin(originHeader);

  res.setHeader("Vary", "Origin");
  if (allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }

  return { hasOrigin, allowedOrigin };
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

export function getLocalClock(
  now: Date,
  timezone: string
): { hour: number; minute: number; formatted: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const rawMinute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  // Guard against ICU returning "24" for midnight under hour12: false
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  const minute = Number.isFinite(rawMinute) ? rawMinute % 60 : 0;

  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return {
    hour,
    minute,
    formatted: `${hh}:${mm} IST`,
  };
}

export function isWithinQuietHours(
  currentMinutes: number,
  quietHours: string
): boolean {
  const parts = quietHours.split("-");
  if (parts.length !== 2) return false;
  const start = parseTimeToMinutes(parts[0]);
  const end = parseTimeToMinutes(parts[1]);
  if (start === null || end === null || start === end) return false;

  if (start > end) {
    // Overnight wrap-around window (e.g., 23:00-08:00)
    return currentMinutes >= start || currentMinutes < end;
  }
  return currentMinutes >= start && currentMinutes < end;
}

export function computePublicAvailability(
  now: Date = new Date(),
  quietHours: string = "23:00-08:00",
  timezone: string = "Asia/Kolkata"
): PublicAvailabilityResult {
  const clock = getLocalClock(now, timezone);
  const currentMinutes = clock.hour * 60 + clock.minute;
  const quiet = isWithinQuietHours(currentMinutes, quietHours);

  return {
    ok: true,
    status: quiet ? "quiet_hours" : "online",
    label: quiet ? "Quiet Hours · IST" : "Online · IST",
    etaText: quiet
      ? "Replies next morning (IST)"
      : "Typically replies within ~15–30 min",
    istTime: clock.formatted,
    timezone,
  };
}

function hashClientIp(clientIp: string): string {
  const normalized = (clientIp || "unknown").trim() || "unknown";
  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 32);
}

function checkInMemoryRateLimit(ipKey: string, nowMs: number): RateLimitResult {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const existing = (inMemoryRateLimits.get(ipKey) || []).filter(
    (ts) => ts > cutoff
  );

  if (existing.length >= RATE_LIMIT_MAX_SUBMISSIONS) {
    inMemoryRateLimits.set(ipKey, existing);
    return { allowed: false, remaining: 0 };
  }

  existing.push(nowMs);
  inMemoryRateLimits.set(ipKey, existing);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_MAX_SUBMISSIONS - existing.length),
  };
}

async function checkFirestoreOrMemoryRateLimit(
  ipKey: string,
  nowMs: number,
  useFirestore: boolean
): Promise<RateLimitResult> {
  const canTryFirestore =
    useFirestore &&
    Boolean(
      process.env.FIREBASE_PROJECT_ID &&
        (process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
          process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
    );

  if (canTryFirestore) {
    try {
      const { db } = await import("../db/firestore.js");
      const docRef = db.collection(RATE_LIMIT_COLLECTION).doc(ipKey);
      const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;

      return await db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const data = snap.exists ? snap.data() : undefined;
        const timestamps: number[] = Array.isArray(data?.timestamps)
          ? data.timestamps.filter(
              (ts: unknown): ts is number =>
                typeof ts === "number" && Number.isFinite(ts) && ts > cutoff
            )
          : [];

        if (timestamps.length >= RATE_LIMIT_MAX_SUBMISSIONS) {
          tx.set(
            docRef,
            { timestamps, updatedAt: nowMs },
            { merge: true }
          );
          return { allowed: false, remaining: 0 };
        }

        timestamps.push(nowMs);
        tx.set(
          docRef,
          { timestamps, updatedAt: nowMs },
          { merge: true }
        );
        return {
          allowed: true,
          remaining: Math.max(0, RATE_LIMIT_MAX_SUBMISSIONS - timestamps.length),
        };
      });
    } catch {
      // Fall back cleanly to in-memory limiter if Firestore is unreachable
    }
  }

  return checkInMemoryRateLimit(ipKey, nowMs);
}

export async function defaultSendTelegram(payload: {
  botToken: string;
  chatId: string;
  text: string;
}): Promise<boolean> {
  const res = await fetch(
    `https://api.telegram.org/bot${payload.botToken}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: payload.chatId,
        text: payload.text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    }
  );
  return res.ok;
}

export function sanitizeSessionContext(
  raw: unknown
): PublicContactSessionContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const out: PublicContactSessionContext = {};

  if (typeof obj.refTag === "string") {
    const cleaned = obj.refTag
      .trim()
      .replace(/[^\w.\-:/]/g, "")
      .slice(0, 48);
    if (cleaned) out.refTag = cleaned;
  }

  if (typeof obj.dwellSeconds === "number" && Number.isFinite(obj.dwellSeconds)) {
    const secs = Math.floor(Math.max(0, Math.min(86400, obj.dwellSeconds)));
    out.dwellSeconds = secs;
  }

  if (Array.isArray(obj.pathHistory)) {
    const paths: string[] = [];
    for (const p of obj.pathHistory.slice(0, 5)) {
      if (typeof p !== "string") continue;
      const cleaned = p
        .trim()
        .replace(/[^\w.\-/:]/g, "")
        .slice(0, 80);
      if (cleaned) paths.push(cleaned.startsWith("/") ? cleaned : `/${cleaned}`);
    }
    if (paths.length > 0) out.pathHistory = paths;
  }

  return Object.keys(out).length > 0 ? out : null;
}

export function formatSessionContextLine(
  ctx: PublicContactSessionContext | null
): string | null {
  if (!ctx) return null;
  const parts: string[] = [];
  if (ctx.refTag) parts.push(`ref=${ctx.refTag}`);
  if (typeof ctx.dwellSeconds === "number") parts.push(`${ctx.dwellSeconds}s`);
  if (ctx.pathHistory && ctx.pathHistory.length > 0) {
    parts.push(ctx.pathHistory.join(" -> "));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export async function handlePublicContactSubmission(
  input: PublicContactInput,
  clientIp: string,
  deps: PublicContactDeps = {}
): Promise<PublicContactResponse> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {
      statusCode: 400,
      body: { ok: false, error: "Invalid JSON payload." },
    };
  }

  // Honeypot trap: silently accept bot submissions without calling Telegram or rate limiting
  if (typeof input.website === "string" && input.website.trim().length > 0) {
    return {
      statusCode: 200,
      body: { ok: true, accepted: true },
    };
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 1 || name.length > 80) {
    return {
      statusCode: 400,
      body: { ok: false, error: "Name must be between 1 and 80 characters." },
    };
  }

  const contact = typeof input.contact === "string" ? input.contact.trim() : "";
  if (contact.length < 3 || contact.length > 120) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        error: "Contact must be between 3 and 120 characters.",
      },
    };
  }

  const topic = typeof input.topic === "string" ? input.topic.trim() : "";
  if (!PUBLIC_CONTACT_TOPICS.includes(topic as PublicContactTopic)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        error: `Topic must be one of: ${PUBLIC_CONTACT_TOPICS.join(", ")}.`,
      },
    };
  }

  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length < 5 || message.length > 1000) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        error: "Message must be between 5 and 1000 characters.",
      },
    };
  }

  // Safe CI / smoke-test dry run: validates payload without Telegram or rate-limit burn
  if (input.dryRun === true) {
    return {
      statusCode: 200,
      body: { ok: true, dryRun: true, validated: true },
    };
  }

  const now = deps.now ?? new Date();
  const quietHours = deps.quietHours ?? process.env.QUIET_HOURS ?? "23:00-08:00";
  const timezone = deps.timezone ?? process.env.TIMEZONE ?? "Asia/Kolkata";
  const ipKey = hashClientIp(clientIp);

  const rateLimit = deps.checkRateLimit
    ? await deps.checkRateLimit(ipKey, now.getTime())
    : await checkFirestoreOrMemoryRateLimit(
        ipKey,
        now.getTime(),
        deps.useFirestoreRateLimit !== false
      );

  if (!rateLimit.allowed) {
    return {
      statusCode: 429,
      body: {
        ok: false,
        error: "Rate limit exceeded. Please email directly.",
      },
    };
  }

  const botToken = deps.telegramBotToken ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId =
    deps.telegramChatId ??
    process.env.TELEGRAM_CHAT_ID ??
    process.env.TELEGRAM_USER_ID;

  if (!botToken || !chatId) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        error: "Telegram relay is temporarily unavailable. Please email directly.",
      },
    };
  }

  const availability = computePublicAvailability(now, quietHours, timezone);
  const contextLine = formatSessionContextLine(
    sanitizeSessionContext(input.sessionContext)
  );
  const textLines = [
    `📬 <b>Portfolio Live Ping</b>`,
    ``,
    `<b>Topic:</b> ${escapeHtml(topic)}`,
    `<b>From:</b> ${escapeHtml(name)}`,
    `<b>Contact:</b> ${escapeHtml(contact)}`,
    `<b>Time:</b> ${escapeHtml(availability.istTime)}`,
  ];
  if (contextLine) {
    textLines.push(`<b>Context:</b> ${escapeHtml(contextLine)}`);
  }
  textLines.push(``, escapeHtml(message));
  const text = textLines.join("\n");

  const sendFn = deps.sendTelegram ?? defaultSendTelegram;
  let delivered = false;
  try {
    delivered = await sendFn({ botToken, chatId, text });
  } catch {
    delivered = false;
  }

  if (!delivered) {
    return {
      statusCode: 502,
      body: {
        ok: false,
        error: "Failed to deliver message. Please email directly.",
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      delivered: true,
      etaText: availability.etaText,
    },
  };
}

const MAX_BODY_BYTES = 32 * 1024;

async function readJsonBody(req: IncomingMessage): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const preParsed = (req as { body?: unknown }).body;
  if (preParsed !== undefined && preParsed !== null) {
    if (typeof preParsed === "object") {
      return { ok: true, data: preParsed };
    }
    if (typeof preParsed === "string") {
      try {
        return { ok: true, data: JSON.parse(preParsed) };
      } catch {
        return { ok: false, error: "Invalid JSON payload." };
      }
    }
  }

  return new Promise((resolve) => {
    let raw = "";
    let exceeded = false;

    req.on("data", (chunk: Buffer | string) => {
      if (exceeded) return;
      raw += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
        exceeded = true;
        resolve({ ok: false, error: "Payload too large." });
      }
    });

    req.on("end", () => {
      if (exceeded) return;
      if (!raw.trim()) {
        resolve({ ok: false, error: "Empty request body." });
        return;
      }
      try {
        resolve({ ok: true, data: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, error: "Invalid JSON payload." });
      }
    });

    req.on("error", () => {
      if (!exceeded) {
        resolve({ ok: false, error: "Failed to read request body." });
      }
    });
  });
}

export function extractClientIp(
  req: IncomingMessage & {
    headers: Record<string, string | string[] | undefined>;
  }
): string {
  const forwarded = req.headers["x-forwarded-for"];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (rawForwarded && typeof rawForwarded === "string") {
    const first = rawForwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = req.headers["x-real-ip"];
  const rawRealIp = Array.isArray(realIp) ? realIp[0] : realIp;
  if (rawRealIp && typeof rawRealIp === "string" && rawRealIp.trim()) {
    return rawRealIp.trim();
  }

  return req.socket?.remoteAddress || "unknown";
}

export async function publicAvailabilityHandler(
  req: IncomingMessage & {
    method?: string;
    headers: Record<string, string | string[] | undefined>;
  },
  res: ServerResponse
): Promise<void> {
  applyPublicCorsHeaders(req, res);
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET") {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "Method Not Allowed" }));
    return;
  }

  const quietHours = process.env.QUIET_HOURS || "23:00-08:00";
  const timezone = process.env.TIMEZONE || "Asia/Kolkata";
  const result = computePublicAvailability(new Date(), quietHours, timezone);

  res.setHeader("Content-Type", "application/json");
  res.statusCode = 200;
  res.end(JSON.stringify(result));
}

export async function publicContactHandler(
  req: IncomingMessage & {
    method?: string;
    headers: Record<string, string | string[] | undefined>;
  },
  res: ServerResponse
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

  const parsed = await readJsonBody(req);
  if (!parsed.ok) {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = parsed.error === "Payload too large." ? 413 : 400;
    res.end(JSON.stringify({ ok: false, error: parsed.error }));
    return;
  }

  const clientIp = extractClientIp(req);
  const response = await handlePublicContactSubmission(
    parsed.data as PublicContactInput,
    clientIp
  );

  res.setHeader("Content-Type", "application/json");
  res.statusCode = response.statusCode;
  res.end(JSON.stringify(response.body));
}
