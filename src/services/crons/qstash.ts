/**
 * Fabric OS — Upstash QStash Next-Run Wakeup Bridge & Signature Verifier
 *
 * Schedules exactly ONE delayed HTTP wakeup in Upstash QStash for the earliest
 * upcoming `nextRunAt` across all enabled Fabric crons/reminders (within QStash's
 * 7-day free delay horizon). This gives exact-second precision with zero idle
 * Vercel serverless invocations.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { db } from "../../db/firestore.js";

export interface QStashWakeupState {
  messageId: string | null;
  scheduledFor: string | null;
  notBeforeSec?: number | null;
  callbackUrl?: string | null;
  updatedAt: string;
  lastWakeupAt?: string | null;
  lastWakeupStatus?: "ok" | "unauthorized" | "error" | null;
  lastWakeupError?: string | null;
}

export interface QStashConfig {
  url: string;
  token: string;
  currentSigningKey: string;
  nextSigningKey: string;
  callbackUrl: string;
}

export interface QStashSyncOptions {
  now?: Date;
  skipQStash?: boolean;
  skipFirestore?: boolean;
  metaFilePath?: string;
  fetcher?: typeof fetch;
  configOverride?: Partial<QStashConfig>;
  firestoreTimeoutMs?: number;
  requestTimeoutMs?: number;
}

export interface QStashSyncResult {
  action:
    | "scheduled"
    | "unchanged"
    | "cancelled"
    | "idle"
    | "beyond_7d_horizon"
    | "unconfigured"
    | "error";
  messageId?: string | null;
  scheduledFor?: string | null;
  notBeforeSec?: number | null;
  error?: string;
}

const META_COLLECTION = "fabric_cron_meta";
const META_DOC_ID = "qstash_wakeup";
const MAX_QSTASH_DELAY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days free tier max delay
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_QSTASH_REQUEST_TIMEOUT_MS = 5000;
let qstashMetaCooldownUntil = 0;

const DEFAULT_META_DIR = process.env.VERCEL
  ? path.resolve("/tmp/fabric_crons")
  : path.resolve(process.cwd(), "data/crons");
const DEFAULT_META_FILE = path.join(DEFAULT_META_DIR, "qstash_wakeup.json");

export function getQStashConfig(override: Partial<QStashConfig> = {}): QStashConfig {
  const defaultPublicBase =
    process.env.FABRIC_PUBLIC_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "https://fabric-hq.vercel.app");

  const defaultCallback = `${defaultPublicBase.replace(/\/+$/, "")}/api/cron?job=dispatch`;

  return {
    url: (override.url ?? process.env.QSTASH_URL ?? "https://qstash-us-east-1.upstash.io").replace(
      /\/+$/,
      ""
    ),
    token: (override.token ?? process.env.QSTASH_TOKEN ?? "").trim(),
    currentSigningKey: (
      override.currentSigningKey ??
      process.env.QSTASH_CURRENT_SIGNING_KEY ??
      ""
    ).trim(),
    nextSigningKey: (
      override.nextSigningKey ??
      process.env.QSTASH_NEXT_SIGNING_KEY ??
      ""
    ).trim(),
    callbackUrl: (
      override.callbackUrl ??
      process.env.FABRIC_QSTASH_CALLBACK_URL ??
      defaultCallback
    ).trim(),
  };
}

export function isQStashConfigured(override: Partial<QStashConfig> = {}): boolean {
  return Boolean(getQStashConfig(override).token);
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadWakeupState(options: QStashSyncOptions): Promise<QStashWakeupState | null> {
  const filePath = options.metaFilePath
    ? path.resolve(options.metaFilePath)
    : DEFAULT_META_FILE;
  const timeoutMs = options.firestoreTimeoutMs ?? DEFAULT_TIMEOUT_MS;

  let cloudState: QStashWakeupState | null = null;
  if (!options.skipFirestore && db && Date.now() >= qstashMetaCooldownUntil) {
    try {
      const doc = await withTimeout(
        db.collection(META_COLLECTION).doc(META_DOC_ID).get(),
        timeoutMs,
        "Firestore qstash meta fetch"
      );
      qstashMetaCooldownUntil = 0;
      if (doc.exists) {
        cloudState = doc.data() as QStashWakeupState;
      }
    } catch {
      qstashMetaCooldownUntil = Date.now() + 15_000;
    }
  }

  let localState: QStashWakeupState | null = null;
  try {
    if (fs.existsSync(filePath)) {
      const raw = await fs.promises.readFile(filePath, "utf-8");
      localState = JSON.parse(raw) as QStashWakeupState;
    }
  } catch {
    // ignore
  }

  if (cloudState && localState) {
    const ct = new Date(cloudState.updatedAt || 0).getTime();
    const lt = new Date(localState.updatedAt || 0).getTime();
    return lt > ct ? localState : cloudState;
  }
  return cloudState || localState;
}

async function saveWakeupState(
  state: QStashWakeupState,
  options: QStashSyncOptions
): Promise<void> {
  const filePath = options.metaFilePath
    ? path.resolve(options.metaFilePath)
    : DEFAULT_META_FILE;
  const timeoutMs = options.firestoreTimeoutMs ?? DEFAULT_TIMEOUT_MS;

  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    await fs.promises.writeFile(filePath, JSON.stringify(state, null, 2), "utf-8");
  } catch {
    // ignore EROFS
  }

  if (!options.skipFirestore && db && Date.now() >= qstashMetaCooldownUntil) {
    try {
      await withTimeout(
        db.collection(META_COLLECTION).doc(META_DOC_ID).set(state),
        timeoutMs,
        "Firestore qstash meta save"
      );
      qstashMetaCooldownUntil = 0;
    } catch {
      qstashMetaCooldownUntil = Date.now() + 15_000;
    }
  }
}

function verifySingleKeyJwt(
  signatureHeader: string,
  signingKey: string,
  rawBody: string,
  expectedUrl?: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): { valid: boolean; payload?: Record<string, any>; error?: string } {
  const parts = signatureHeader.trim().split(".");
  if (parts.length !== 3) {
    return { valid: false, error: "invalid_jwt_format" };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const computedSig = crypto
    .createHmac("sha256", signingKey)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");

  const sigBuf = Buffer.from(encodedSignature);
  const expBuf = Buffer.from(computedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, error: "invalid_signature" };
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return { valid: false, error: "invalid_payload_json" };
  }

  if (payload.iss !== "Upstash") {
    return { valid: false, error: "invalid_issuer" };
  }

  if (typeof payload.exp === "number" && nowSec >= payload.exp) {
    return { valid: false, error: "token_expired" };
  }

  if (typeof payload.nbf === "number" && nowSec < payload.nbf) {
    return { valid: false, error: "token_not_yet_valid" };
  }

  if (expectedUrl && payload.sub) {
    try {
      const subUrl = new URL(String(payload.sub));
      const expUrl = new URL(expectedUrl);
      const sameHost = subUrl.host === expUrl.host;
      const validPath =
        subUrl.pathname === expUrl.pathname || subUrl.pathname.includes("/api/cron");
      if (!sameHost || !validPath) {
        return { valid: false, error: "subject_url_mismatch" };
      }
    } catch {
      if (payload.sub !== expectedUrl) {
        return { valid: false, error: "subject_url_mismatch" };
      }
    }
  }

  if (typeof payload.body === "string") {
    const computedBodyHash = crypto
      .createHash("sha256")
      .update(rawBody || "")
      .digest("base64url");
    const claimBuf = Buffer.from(payload.body);
    const actualBuf = Buffer.from(computedBodyHash);
    if (claimBuf.length !== actualBuf.length || !crypto.timingSafeEqual(claimBuf, actualBuf)) {
      return { valid: false, error: "body_hash_mismatch" };
    }
  }

  return { valid: true, payload };
}

/**
 * Cryptographically verifies an incoming `Upstash-Signature` JWT header against
 * `QSTASH_CURRENT_SIGNING_KEY` and fallback `QSTASH_NEXT_SIGNING_KEY`.
 */
export function verifyQStashSignature(params: {
  signature?: string;
  rawBody: string;
  expectedUrl?: string;
  currentSigningKey?: string;
  nextSigningKey?: string;
  nowSec?: number;
}): { valid: boolean; payload?: Record<string, any>; error?: string } {
  const sig = (params.signature || "").trim();
  if (!sig) {
    return { valid: false, error: "missing_signature" };
  }

  const cfg = getQStashConfig();
  const keys = [
    params.currentSigningKey ?? cfg.currentSigningKey,
    params.nextSigningKey ?? cfg.nextSigningKey,
  ].filter((k): k is string => Boolean(k && k.trim()));

  if (keys.length === 0) {
    return { valid: false, error: "no_signing_keys_configured" };
  }

  let lastError = "invalid_signature";
  for (const key of keys) {
    const res = verifySingleKeyJwt(
      sig,
      key,
      params.rawBody,
      params.expectedUrl,
      params.nowSec
    );
    if (res.valid) {
      return res;
    }
    lastError = res.error || lastError;
  }

  return { valid: false, error: lastError };
}

async function fetchWithAbortTimeout(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetcher(url, { ...init, signal: controller.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`QStash request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function cancelQStashMessage(
  cfg: QStashConfig,
  messageId: string,
  fetcher: typeof fetch,
  requestTimeoutMs: number = DEFAULT_QSTASH_REQUEST_TIMEOUT_MS
): Promise<void> {
  try {
    await fetchWithAbortTimeout(
      fetcher,
      `${cfg.url}/v2/messages/${encodeURIComponent(messageId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
        },
      },
      requestTimeoutMs
    );
  } catch {
    // Best-effort cancellation (message may already be delivered or expired)
  }
}

/**
 * Ensures Upstash QStash holds a single delayed wakeup for the earliest upcoming `nextRunAt`.
 */
export async function syncQStashWakeup(
  earliestNextRunAt: string | null,
  options: QStashSyncOptions = {}
): Promise<QStashSyncResult> {
  if (options.skipQStash) {
    return { action: "unconfigured" };
  }

  const cfg = getQStashConfig(options.configOverride);
  if (!cfg.token) {
    return { action: "unconfigured" };
  }

  const fetcher = options.fetcher || globalThis.fetch;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_QSTASH_REQUEST_TIMEOUT_MS;
  const now = options.now || new Date();
  const nowMs = now.getTime();
  const saved = await loadWakeupState(options);

  if (!earliestNextRunAt) {
    if (saved?.messageId) {
      await cancelQStashMessage(cfg, saved.messageId, fetcher, requestTimeoutMs);
    }
    await saveWakeupState(
      {
        messageId: null,
        scheduledFor: null,
        notBeforeSec: null,
        callbackUrl: null,
        updatedAt: now.toISOString(),
      },
      options
    );
    return { action: saved?.messageId ? "cancelled" : "idle", messageId: null, scheduledFor: null };
  }

  const targetMs = new Date(earliestNextRunAt).getTime();
  if (Number.isNaN(targetMs)) {
    return { action: "error", error: `Invalid earliestNextRunAt '${earliestNextRunAt}'` };
  }

  // Beyond QStash's 7-day free delay horizon: daily sweep will schedule once inside window
  if (targetMs - nowMs > MAX_QSTASH_DELAY_MS) {
    return {
      action: "beyond_7d_horizon",
      scheduledFor: earliestNextRunAt,
      messageId: saved?.messageId ?? null,
    };
  }

  const notBeforeSec = Math.max(Math.floor(targetMs / 1000), Math.floor(nowMs / 1000) + 1);

  if (
    saved?.messageId &&
    saved?.notBeforeSec === notBeforeSec &&
    saved?.scheduledFor === earliestNextRunAt &&
    saved?.callbackUrl === cfg.callbackUrl
  ) {
    return {
      action: "unchanged",
      messageId: saved.messageId,
      scheduledFor: saved.scheduledFor,
      notBeforeSec,
    };
  }

  // Cancel superseded pending wakeup before publishing the new earliest wakeup
  if (saved?.messageId) {
    await cancelQStashMessage(cfg, saved.messageId, fetcher, requestTimeoutMs);
  }

  try {
    const publishEndpoint = `${cfg.url}/v2/publish/${cfg.callbackUrl}`;
    const bodyStr = JSON.stringify({
      source: "qstash",
      trigger: "next_run_wakeup",
      scheduledFor: earliestNextRunAt,
    });

    const resp = await fetchWithAbortTimeout(
      fetcher,
      publishEndpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
          "Upstash-Not-Before": String(notBeforeSec),
          "Upstash-Retries": "3",
        },
        body: bodyStr,
      },
      requestTimeoutMs
    );

    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      return {
        action: "error",
        error: `QStash publish failed (${resp.status}): ${errText}`,
      };
    }

    const resJson = (await resp.json().catch(() => ({}))) as { messageId?: string };
    const messageId = resJson.messageId || `qstash_${notBeforeSec}`;

    await saveWakeupState(
      {
        messageId,
        scheduledFor: earliestNextRunAt,
        notBeforeSec,
        callbackUrl: cfg.callbackUrl,
        updatedAt: now.toISOString(),
      },
      options
    );

    return {
      action: "scheduled",
      messageId,
      scheduledFor: earliestNextRunAt,
      notBeforeSec,
    };
  } catch (err: any) {
    return {
      action: "error",
      error: err?.message || String(err),
    };
  }
}

/**
 * Records the last QStash wakeup callback outcome (status + safe error reason code only,
 * never secret values) in `fabric_cron_meta/qstash_wakeup`.
 */
export async function recordQStashWakeupOutcome(
  outcome: {
    status: "ok" | "unauthorized" | "error";
    error?: string | null;
  },
  options: QStashSyncOptions = {}
): Promise<void> {
  const nowIso = (options.now || new Date()).toISOString();
  const saved = await loadWakeupState(options);
  const next: QStashWakeupState = {
    messageId: saved?.messageId ?? null,
    scheduledFor: saved?.scheduledFor ?? null,
    notBeforeSec: saved?.notBeforeSec ?? null,
    callbackUrl: saved?.callbackUrl ?? null,
    updatedAt: saved?.updatedAt || nowIso,
    lastWakeupAt: nowIso,
    lastWakeupStatus: outcome.status,
    lastWakeupError: outcome.error ? String(outcome.error).slice(0, 120) : null,
  };
  await saveWakeupState(next, options);
}
