/**
 * Fabric HQ — Frictionless Operator Console Authentication
 *
 * Replaces raw Bearer secret localStorage with an `HttpOnly; Secure; SameSite=Lax`
 * 30-day JWT session cookie (`fabric_session`), supporting:
 * 1. Telegram 1-Tap Login (challenge poll + 5-min magic link)
 * 2. Telegram Mini App Auto-Auth (HMAC-SHA256 `WebAppData` initData verification)
 * 3. Operator Passphrase fallback (`FABRIC_CONSOLE_PASSWORD || FABRIC_API_SECRET`)
 * 4. Server-to-server Bearer / `x-fabric-secret` bypass for automated verification
 */

import crypto from "crypto";
import type { IncomingMessage } from "http";
import { mintJwt, verifyJwt } from "../auth/jwt.js";
import { db } from "../db/firestore.js";

export const SESSION_COOKIE_NAME = "fabric_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const MAGIC_TOKEN_TTL_SECONDS = 5 * 60; // 5 minutes
export const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const CONSOLE_AUTH_COLLECTION = "fabric_console_auth";

export type ConsoleAuthMethod =
  | "cookie"
  | "bearer"
  | "telegram_1tap"
  | "telegram_webapp"
  | "passphrase";

export interface CockpitSessionInfo {
  authenticated: boolean;
  method?: ConsoleAuthMethod;
  sub?: string;
  expiresAt?: string | null;
}

export interface AuthChallengeRecord {
  id: string;
  nonce: string;
  status: "pending" | "approved" | "denied" | "consumed";
  createdAt: string;
  expiresAt: string;
  decidedAt?: string | null;
  decidedBy?: string | null;
}

export interface AuthConfigOverrides {
  jwtSecret?: string;
  botToken?: string;
  operatorUserId?: string;
  passphrase?: string;
  publicBaseUrl?: string;
  skipFirestore?: boolean;
  now?: Date;
  fetcher?: typeof fetch;
}

const memoryChallenges = new Map<string, AuthChallengeRecord>();

function resolveJwtSecret(override?: string): string {
  return (
    override ??
    process.env.FABRIC_SESSION_SECRET ??
    process.env.FABRIC_API_SECRET ??
    process.env.TELEGRAM_BOT_TOKEN ??
    ""
  ).trim();
}

function resolvePassphrase(override?: string): string {
  return (
    override ??
    process.env.FABRIC_CONSOLE_PASSWORD ??
    process.env.FABRIC_API_SECRET ??
    ""
  ).trim();
}

function resolveOperatorUserId(override?: string): string {
  return (override ?? process.env.TELEGRAM_USER_ID ?? "1131646846").trim();
}

function resolveBotToken(override?: string): string {
  return (override ?? process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
}

function resolvePublicBaseUrl(override?: string): string {
  return (
    override ??
    process.env.FABRIC_PUBLIC_URL ??
    process.env.FABRIC_VERCEL_URL ??
    "https://fabric-hq.vercel.app"
  )
    .trim()
    .replace(/\/+$/, "");
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookies(cookieHeader: string | string[] | undefined): Record<string, string> {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader || "";
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildSessionCookieHeader(
  token: string,
  options: { maxAgeSec?: number; secure?: boolean } = {}
): string {
  const maxAge = options.maxAgeSec ?? SESSION_TTL_SECONDS;
  const isLocal = process.env.NODE_ENV === "development" && !process.env.VERCEL;
  const secure = options.secure ?? !isLocal;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function mintCockpitSessionToken(
  sub: string,
  method: ConsoleAuthMethod,
  options: { jwtSecret?: string; ttlSeconds?: number; nowSec?: number } = {}
): { token: string; expiresAt: string } {
  const secret = resolveJwtSecret(options.jwtSecret);
  if (!secret) {
    throw new Error("Session secret is not configured (set FABRIC_API_SECRET)");
  }
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + (options.ttlSeconds ?? SESSION_TTL_SECONDS);
  const token = mintJwt(
    {
      sub,
      iat: nowSec,
      exp,
      scope: "cockpit:operator",
      type: "cockpit_session",
      authMethod: method,
    },
    secret
  );
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyCockpitSessionToken(
  token: string,
  options: { jwtSecret?: string } = {}
): CockpitSessionInfo {
  const secret = resolveJwtSecret(options.jwtSecret);
  if (!secret || !token) return { authenticated: false };
  const verified = verifyJwt(token, secret);
  if (!verified.valid || !verified.payload) return { authenticated: false };
  if (verified.payload.scope !== "cockpit:operator") return { authenticated: false };
  return {
    authenticated: true,
    method: (verified.payload.authMethod as ConsoleAuthMethod) || "cookie",
    sub: verified.payload.sub,
    expiresAt:
      typeof verified.payload.exp === "number"
        ? new Date(verified.payload.exp * 1000).toISOString()
        : null,
  };
}

export function authorizeCockpitRequest(
  headers: IncomingMessage["headers"],
  options: { jwtSecret?: string; expectedApiSecret?: string } = {}
): CockpitSessionInfo {
  const apiSecret = (options.expectedApiSecret ?? process.env.FABRIC_API_SECRET ?? "").trim();
  const authHeader = Array.isArray(headers?.authorization)
    ? headers.authorization[0]
    : headers?.authorization;
  const secretHeader = Array.isArray(headers?.["x-fabric-secret"])
    ? headers["x-fabric-secret"][0]
    : headers?.["x-fabric-secret"];

  // 1. Server-to-server Bearer / x-fabric-secret
  if (apiSecret) {
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const candidate = authHeader.slice("Bearer ".length).trim();
      if (candidate && constantTimeEqual(candidate, apiSecret)) {
        return { authenticated: true, method: "bearer", sub: "api_secret", expiresAt: null };
      }
    }
    if (secretHeader && constantTimeEqual(secretHeader.trim(), apiSecret)) {
      return { authenticated: true, method: "bearer", sub: "api_secret", expiresAt: null };
    }
  }

  // 2. HttpOnly JWT cookie
  const cookies = parseCookies(headers?.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const res = verifyCockpitSessionToken(cookieToken, { jwtSecret: options.jwtSecret });
    if (res.authenticated) return res;
  }

  return { authenticated: false };
}

export function isPassphraseConfigured(override?: string): boolean {
  return Boolean(resolvePassphrase(override));
}

export function verifyOperatorPassphrase(
  candidate: string,
  override?: string
): boolean {
  const expected = resolvePassphrase(override);
  if (!expected || !candidate) return false;
  return constantTimeEqual(candidate.trim(), expected);
}

/**
 * Verifies Telegram Mini App `window.Telegram.WebApp.initData` using HMAC-SHA256:
 * secret_key = HMAC_SHA256("WebAppData", botToken)
 * hash = HMAC_SHA256(secret_key, data_check_string)
 */
export function verifyTelegramWebAppInitData(
  initData: string,
  options: AuthConfigOverrides = {}
): { ok: boolean; userId?: string; error?: string } {
  const botToken = resolveBotToken(options.botToken);
  const expectedUserId = resolveOperatorUserId(options.operatorUserId);
  if (!botToken) return { ok: false, error: "telegram_bot_token_missing" };
  if (!initData || typeof initData !== "string") {
    return { ok: false, error: "missing_init_data" };
  }

  const params = new URLSearchParams(initData);
  const providedHash = (params.get("hash") || "").trim();
  if (!providedHash) return { ok: false, error: "missing_hash" };
  params.delete("hash");

  const entries = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const computedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const providedBuf = Buffer.from(providedHash, "utf8");
  const computedBuf = Buffer.from(computedHash, "utf8");
  if (
    providedBuf.length !== computedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, computedBuf)
  ) {
    return { ok: false, error: "invalid_signature" };
  }

  // Freshness check (24h window)
  const authDate = Number(params.get("auth_date") || "0");
  const nowSec = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > 86400) {
    return { ok: false, error: "init_data_expired" };
  }

  const userJson = params.get("user");
  if (!userJson) return { ok: false, error: "missing_user" };
  let parsedUser: { id?: number | string };
  try {
    parsedUser = JSON.parse(userJson) as { id?: number | string };
  } catch {
    return { ok: false, error: "invalid_user_json" };
  }
  const userId = parsedUser?.id !== undefined ? String(parsedUser.id) : "";
  if (!userId) return { ok: false, error: "missing_user_id" };
  if (expectedUserId && userId !== expectedUserId) {
    return { ok: false, error: "unauthorized_telegram_user" };
  }
  return { ok: true, userId };
}

function signChallengeToken(id: string, nonce: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(`${id}:${nonce}`).digest("base64url");
}

function shouldSkipFirestore(override?: boolean): boolean {
  return Boolean(override) || !db || process.env.FABRIC_SKIP_FIRESTORE === "1";
}

async function saveChallenge(
  record: AuthChallengeRecord,
  skipFirestore?: boolean
): Promise<void> {
  memoryChallenges.set(record.id, record);
  if (!shouldSkipFirestore(skipFirestore)) {
    try {
      await db.collection(CONSOLE_AUTH_COLLECTION).doc(record.id).set(record, { merge: true });
    } catch {
      // Fallback remains in-memory
    }
  }
}

async function loadChallenge(
  id: string,
  skipFirestore?: boolean
): Promise<AuthChallengeRecord | null> {
  if (!shouldSkipFirestore(skipFirestore)) {
    try {
      const doc = await db.collection(CONSOLE_AUTH_COLLECTION).doc(id).get();
      if (doc.exists) {
        const data = doc.data() as AuthChallengeRecord;
        memoryChallenges.set(id, data);
        return data;
      }
    } catch {
      // Fallback to memory map
    }
  }
  return memoryChallenges.get(id) ?? null;
}

export async function createTelegramAuthChallenge(
  options: AuthConfigOverrides = {}
): Promise<{
  ok: boolean;
  challengeId?: string;
  challengeToken?: string;
  expiresAt?: string;
  telegramSent?: boolean;
  error?: string;
}> {
  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  const botToken = resolveBotToken(options.botToken);
  const operatorId = resolveOperatorUserId(options.operatorUserId);
  if (!jwtSecret) return { ok: false, error: "Session secret unconfigured" };

  const now = options.now ?? new Date();
  const id = `chg_${now.getTime().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
  const nonce = crypto.randomBytes(16).toString("base64url");
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS).toISOString();
  const record: AuthChallengeRecord = {
    id,
    nonce,
    status: "pending",
    createdAt: now.toISOString(),
    expiresAt,
    decidedAt: null,
    decidedBy: null,
  };
  await saveChallenge(record, options.skipFirestore);

  const challengeToken = signChallengeToken(id, nonce, jwtSecret);
  const nowSec = Math.floor(now.getTime() / 1000);
  const magicToken = mintJwt(
    {
      sub: operatorId || "operator",
      iat: nowSec,
      exp: nowSec + MAGIC_TOKEN_TTL_SECONDS,
      scope: "cockpit:magic",
      type: "magic_login",
      challengeId: id,
    },
    jwtSecret
  );
  const baseUrl = resolvePublicBaseUrl(options.publicBaseUrl);
  const magicUrl = `${baseUrl}/api/dashboard?auth=magic&token=${encodeURIComponent(magicToken)}`;

  let telegramSent = false;
  let telegramError = "";
  if (!botToken) {
    telegramError = "TELEGRAM_BOT_TOKEN is not configured";
  } else if (!operatorId) {
    telegramError = "TELEGRAM_USER_ID is not configured";
  } else {
    const fetcher = options.fetcher ?? globalThis.fetch;
    try {
      const resp = await fetcher(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: operatorId,
          text:
            `<b>Fabric HQ Sign-In Request</b>\n` +
            `<blockquote>Approve this login to open your cozy Command Console (valid 5 min).</blockquote>\n` +
            `Challenge: <code>${id}</code>`,
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: "✅ Approve Console Login",
                  callback_data: `console:auth:approve:${id}`,
                },
                {
                  text: "🚫 Deny",
                  callback_data: `console:auth:deny:${id}`,
                },
              ],
              [
                {
                  text: "🔗 Direct 1-Tap Sign In",
                  url: magicUrl,
                },
              ],
            ],
          },
        }),
      });
      if (resp.ok) {
        telegramSent = true;
      } else {
        telegramSent = false;
        try {
          const body = (await resp.json()) as { description?: string };
          telegramError = body?.description
            ? `Telegram API error (${resp.status}): ${body.description}`
            : `Telegram API error (${resp.status})`;
        } catch {
          telegramError = `Telegram API error (${resp.status})`;
        }
      }
    } catch (err) {
      telegramSent = false;
      telegramError =
        err instanceof Error && err.message
          ? `Telegram request failed: ${err.message}`
          : "Telegram request failed";
    }
  }

  if (!telegramSent) {
    return {
      ok: false,
      telegramSent: false,
      error: telegramError || "Failed to send Telegram approval prompt",
    };
  }

  return {
    ok: true,
    challengeId: id,
    challengeToken,
    expiresAt,
    telegramSent,
  };
}

export async function decideTelegramAuthChallenge(
  challengeId: string,
  decision: "approved" | "denied",
  decidedBy: string,
  options: AuthConfigOverrides = {}
): Promise<{ ok: boolean; status?: string; error?: string }> {
  const expectedUserId = resolveOperatorUserId(options.operatorUserId);
  if (expectedUserId && decidedBy !== expectedUserId) {
    return { ok: false, error: "unauthorized_operator" };
  }
  const record = await loadChallenge(challengeId, options.skipFirestore);
  if (!record) return { ok: false, error: "challenge_not_found" };
  const now = options.now ?? new Date();
  if (Date.parse(record.expiresAt) < now.getTime()) {
    return { ok: false, error: "challenge_expired" };
  }
  if (record.status !== "pending") {
    return { ok: false, error: `challenge_already_${record.status}` };
  }
  const updated: AuthChallengeRecord = {
    ...record,
    status: decision,
    decidedAt: now.toISOString(),
    decidedBy,
  };
  await saveChallenge(updated, options.skipFirestore);
  return { ok: true, status: decision };
}

export async function pollTelegramAuthChallenge(
  challengeId: string,
  challengeToken: string,
  options: AuthConfigOverrides = {}
): Promise<{
  ok: boolean;
  authenticated: boolean;
  status: string;
  sessionToken?: string;
  expiresAt?: string;
  error?: string;
}> {
  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  if (!jwtSecret) {
    return { ok: false, authenticated: false, status: "error", error: "Session secret unconfigured" };
  }
  const record = await loadChallenge(challengeId, options.skipFirestore);
  if (!record) {
    return { ok: false, authenticated: false, status: "not_found", error: "Challenge not found" };
  }
  const expectedToken = signChallengeToken(record.id, record.nonce, jwtSecret);
  if (!constantTimeEqual(challengeToken || "", expectedToken)) {
    return { ok: false, authenticated: false, status: "unauthorized", error: "Invalid challenge token" };
  }
  const now = options.now ?? new Date();
  if (Date.parse(record.expiresAt) < now.getTime()) {
    return { ok: false, authenticated: false, status: "expired", error: "Challenge expired" };
  }
  if (record.status === "denied") {
    return { ok: true, authenticated: false, status: "denied" };
  }
  if (record.status === "consumed") {
    return { ok: false, authenticated: false, status: "consumed", error: "Challenge already used" };
  }
  if (record.status !== "approved") {
    return { ok: true, authenticated: false, status: "pending" };
  }

  // Consume one-time challenge and mint 30d session JWT
  await saveChallenge({ ...record, status: "consumed" }, options.skipFirestore);
  const { token, expiresAt } = mintCockpitSessionToken(
    record.decidedBy || resolveOperatorUserId(options.operatorUserId) || "operator",
    "telegram_1tap",
    { jwtSecret, nowSec: Math.floor(now.getTime() / 1000) }
  );
  return {
    ok: true,
    authenticated: true,
    status: "approved",
    sessionToken: token,
    expiresAt,
  };
}

export async function consumeMagicAuthToken(
  magicToken: string,
  options: AuthConfigOverrides = {}
): Promise<{
  ok: boolean;
  sessionToken?: string;
  expiresAt?: string;
  error?: string;
}> {
  const jwtSecret = resolveJwtSecret(options.jwtSecret);
  if (!jwtSecret) return { ok: false, error: "Session secret unconfigured" };
  const verified = verifyJwt(magicToken, jwtSecret);
  if (!verified.valid || !verified.payload) {
    return { ok: false, error: verified.error || "invalid_magic_token" };
  }
  if (verified.payload.scope !== "cockpit:magic") {
    return { ok: false, error: "invalid_magic_scope" };
  }
  const challengeId = String(verified.payload.challengeId || "");
  if (challengeId) {
    const record = await loadChallenge(challengeId, options.skipFirestore);
    if (!record || record.status === "consumed" || record.status === "denied") {
      return { ok: false, error: "challenge_invalid_or_used" };
    }
    await saveChallenge(
      { ...record, status: "consumed", decidedAt: new Date().toISOString(), decidedBy: verified.payload.sub },
      options.skipFirestore
    );
  }
  const { token, expiresAt } = mintCockpitSessionToken(
    verified.payload.sub || "operator",
    "telegram_1tap",
    { jwtSecret }
  );
  return { ok: true, sessionToken: token, expiresAt };
}
