/**
 * Fabric OS — Dual-Tier Cron & Reminder Persistence Store
 *
 * Stores scheduled cron jobs and on-demand reminders in:
 * 1. Google Cloud Firestore (collection: `fabric_crons`)
 * 2. Local JSON disk blackboard (`data/crons/jobs.json`, or `/tmp/fabric_crons/jobs.json` on Vercel)
 *
 * Built-in system jobs (`morning_briefing`, `weekly_sentinel`) are seeded cleanly
 * on first access so existing Telegram scheduled updates can be inspected, paused,
 * rescheduled, or triggered via the REST API and MCP tools.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  db,
  FIRESTORE_READ_CACHE_TTL_MS,
  isFirestoreCircuitBreakerOpen,
  resetFirestoreCircuitBreaker,
  shouldSkipFirestoreGlobal,
  tripFirestoreCircuitBreaker,
} from "./firestore.js";
import { config } from "../config/env.js";
import {
  DEFAULT_CRON_TIMEZONE,
  computeNextCronRun,
  computeNextIntervalRun,
  parseIntervalMinutes,
  parseRunAtInput,
  parseTimeWindow,
  validateCronExpression,
  validateTimezone,
  type CronTimeWindow,
} from "../services/crons/parser.js";
import {
  syncQStashWakeup,
  type QStashSyncOptions,
  type QStashSyncResult,
} from "../services/crons/qstash.js";

export type CronScheduleType = "cron" | "once" | "interval";

export type CronJobType =
  | "reminder"
  | "briefing"
  | "sentinel"
  | "consolidation"
  | "heartbeat_dawn"
  | "heartbeat_midday"
  | "heartbeat_twilight"
  | "prompt"
  | "webhook"
  | "htn_task"
  | "instagram_sync";

export type CronChannel = "telegram" | "sms" | "both" | "webhook";
export type CronRunStatus = "ok" | "error" | "skipped";

export interface CronRunHistoryEntry {
  at: string;
  status: CronRunStatus;
  durationMs?: number;
  deliveredChannels?: string[];
  suppressedReason?: string | null;
  preview?: string | null;
  error?: string | null;
}

export interface CronJobRecord {
  id: string;
  key: string;
  title: string;
  userId: string;
  scheduleType: CronScheduleType;
  schedule?: string;
  interval?: string;
  intervalMinutes?: number;
  runAt?: string;
  timezone: string;
  activeWindow?: CronTimeWindow | null;
  quietHours?: CronTimeWindow | null;
  expiresAt?: string | null;
  jobType: CronJobType;
  message: string;
  channel: CronChannel;
  deliverAsVoice?: boolean;
  contextSources?: string[];
  condition?: string | null;
  webhookUrl?: string | null;
  webhookMethod?: "POST" | "GET" | "PUT";
  webhookHeaders?: Record<string, string> | null;
  enabled: boolean;
  systemManaged?: boolean;
  nextRunAt: string | null;
  lastRunAt?: string | null;
  lastRunSlot?: string | null;
  lastStatus?: CronRunStatus | null;
  lastError?: string | null;
  runCount: number;
  maxRuns?: number | null;
  recentRuns?: CronRunHistoryEntry[];
  isDeleted?: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CronStoreOptions {
  filePath?: string;
  skipFirestore?: boolean;
  seedDefaults?: boolean;
  firestoreTimeoutMs?: number;
  skipWakeupSync?: boolean;
  qstashOptions?: QStashSyncOptions;
}

export interface CronListFilter {
  userId?: string;
  enabled?: boolean;
  jobType?: CronJobType | string;
  scheduleType?: CronScheduleType | string;
  query?: string;
  key?: string;
  id?: string;
  includeDeleted?: boolean;
  limit?: number;
}

export interface CreateCronJobInput {
  key?: string;
  title?: string;
  userId?: string;
  scheduleType?: CronScheduleType;
  schedule?: string;
  interval?: string | number;
  intervalMinutes?: number;
  runAt?: string;
  timezone?: string;
  activeWindow?: CronTimeWindow | string | Record<string, any> | null;
  quietHours?: CronTimeWindow | string | Record<string, any> | null;
  expiresAt?: string | null;
  jobType?: CronJobType;
  message: string;
  channel?: CronChannel;
  contextSources?: string[];
  condition?: string | null;
  webhookUrl?: string | null;
  webhookMethod?: "POST" | "GET" | "PUT";
  webhookHeaders?: Record<string, string> | null;
  enabled?: boolean;
  maxRuns?: number | null;
  upsert?: boolean;
}

export interface UpdateCronJobInput {
  key?: string;
  title?: string;
  userId?: string;
  scheduleType?: CronScheduleType;
  schedule?: string;
  interval?: string | number;
  intervalMinutes?: number;
  runAt?: string;
  timezone?: string;
  activeWindow?: CronTimeWindow | string | Record<string, any> | null;
  quietHours?: CronTimeWindow | string | Record<string, any> | null;
  expiresAt?: string | null;
  jobType?: CronJobType;
  message?: string;
  channel?: CronChannel;
  contextSources?: string[] | null;
  condition?: string | null;
  webhookUrl?: string | null;
  webhookMethod?: "POST" | "GET" | "PUT";
  webhookHeaders?: Record<string, string> | null;
  enabled?: boolean;
  maxRuns?: number | null;
}

const FIRESTORE_COLLECTION = "fabric_crons";
const DEFAULT_FIRESTORE_TIMEOUT_MS = 4500;

let cronFirestoreSnapshotCache: { docs: CronJobRecord[]; expiresAt: number } | null = null;

export function invalidateCronReadCache(): void {
  cronFirestoreSnapshotCache = null;
}

function shouldSkipFirestore(options?: CronStoreOptions): boolean {
  return shouldSkipFirestoreGlobal(options?.skipFirestore);
}

function isFirestoreInCooldown(): boolean {
  return isFirestoreCircuitBreakerOpen();
}

function noteFirestoreFailure(err: any): void {
  tripFirestoreCircuitBreaker(err);
}

const DEFAULT_CRONS_DIR = process.env.VERCEL
  ? path.resolve("/tmp/fabric_crons")
  : path.resolve(process.cwd(), "data/crons");
const DEFAULT_CRONS_FILE = path.join(DEFAULT_CRONS_DIR, "jobs.json");
const BUNDLED_CRONS_FILE = path.resolve(process.cwd(), "data/crons/jobs.json");

export const VALID_JOB_TYPES: CronJobType[] = [
  "reminder",
  "briefing",
  "sentinel",
  "consolidation",
  "heartbeat_dawn",
  "heartbeat_midday",
  "heartbeat_twilight",
  "prompt",
  "webhook",
  "htn_task",
  "instagram_sync",
];

const MAX_RECENT_RUNS = 10;

export const VALID_CHANNELS: CronChannel[] = ["telegram", "sms", "both", "webhook"];

function resolveFilePath(options?: CronStoreOptions): string {
  return options?.filePath ? path.resolve(options.filePath) : DEFAULT_CRONS_FILE;
}

function normalizeKey(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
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

/**
 * Loads cron jobs from the local JSON store.
 */
export async function loadLocalCronJobs(options?: CronStoreOptions): Promise<CronJobRecord[]> {
  const filePath = resolveFilePath(options);
  try {
    if (fs.existsSync(filePath)) {
      const raw = await fs.promises.readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CronJobRecord[]) : [];
    }
    if (!options?.filePath && process.env.VERCEL && fs.existsSync(BUNDLED_CRONS_FILE)) {
      const raw = await fs.promises.readFile(BUNDLED_CRONS_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CronJobRecord[]) : [];
    }
    return [];
  } catch (err) {
    console.warn("[CronStore] Could not read local cron file:", err);
    return [];
  }
}

/**
 * Persists cron jobs to the local JSON store.
 */
export async function saveLocalCronJobs(
  jobs: CronJobRecord[],
  options?: CronStoreOptions
): Promise<void> {
  const filePath = resolveFilePath(options);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    await fs.promises.writeFile(filePath, JSON.stringify(jobs, null, 2), "utf-8");
  } catch (err) {
    console.warn("[CronStore] Could not save local cron file:", err);
  }
}

function buildDefaultSystemJobs(now: Date = new Date()): CronJobRecord[] {
  const nowIso = now.toISOString();
  const defaultUserId = config.telegramUserId;
  const tz = DEFAULT_CRON_TIMEZONE;

  return [
    {
      id: "cron_morning_briefing",
      key: "morning_briefing",
      title: "Morning Recon Daily Flight Plan",
      userId: defaultUserId,
      scheduleType: "cron",
      schedule: "30 7 * * *",
      timezone: tz,
      jobType: "briefing",
      message: "Daily Morning Recon Briefing, DSA Foundry spark & 4F Focus Budget",
      channel: "telegram",
      enabled: true,
      systemManaged: true,
      nextRunAt: computeNextCronRun("30 7 * * *", tz, now).toISOString(),
      lastRunAt: null,
      lastRunSlot: null,
      lastStatus: null,
      lastError: null,
      runCount: 0,
      maxRuns: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "cron_weekly_sentinel",
      key: "weekly_sentinel",
      title: "Sentinel Weekly Reconnaissance Audit",
      userId: defaultUserId,
      scheduleType: "cron",
      schedule: "30 19 * * 0",
      timezone: tz,
      jobType: "sentinel",
      message: "Weekly 7-day 4F telemetry, malware detection & Aristotelian calibration audit",
      channel: "telegram",
      enabled: true,
      systemManaged: true,
      nextRunAt: computeNextCronRun("30 19 * * 0", tz, now).toISOString(),
      lastRunAt: null,
      lastRunSlot: null,
      lastStatus: null,
      lastError: null,
      runCount: 0,
      maxRuns: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

async function fetchAllMergedJobs(options?: CronStoreOptions): Promise<CronJobRecord[]> {
  const timeoutMs = options?.firestoreTimeoutMs ?? DEFAULT_FIRESTORE_TIMEOUT_MS;
  const byId = new Map<string, CronJobRecord>();
  let firestoreFailed = false;

  if (!shouldSkipFirestore(options) && db) {
    const cached = cronFirestoreSnapshotCache;
    if (cached && cached.expiresAt > Date.now()) {
      for (const doc of cached.docs) {
        if (doc && doc.id) byId.set(doc.id, doc);
      }
    } else {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const snap = await withTimeout(
            db.collection(FIRESTORE_COLLECTION).get(),
            timeoutMs,
            "Firestore cron fetch"
          );
          resetFirestoreCircuitBreaker();
          firestoreFailed = false;
          const fetched: CronJobRecord[] = [];
          snap.forEach((doc) => {
            const data = doc.data() as CronJobRecord;
            if (data && data.id) {
              byId.set(data.id, data);
              fetched.push(data);
            }
          });
          cronFirestoreSnapshotCache = {
            docs: fetched,
            expiresAt: Date.now() + FIRESTORE_READ_CACHE_TTL_MS,
          };
          break;
        } catch (err: any) {
          const msg = String(err?.message || err || "").toLowerCase();
          const isTimeout = msg.includes("timed out");
          if (attempt === 1 && isTimeout) {
            continue;
          }
          firestoreFailed = true;
          noteFirestoreFailure(err);
          console.warn("[CronStore] Firestore fetch warning, using local store:", err?.message);
        }
      }
    }
  }

  const local = await loadLocalCronJobs(options);
  for (const job of local) {
    const existing = byId.get(job.id);
    if (!existing) {
      byId.set(job.id, job);
    } else {
      // Keep whichever record has the newer updatedAt timestamp
      const existingTime = new Date(existing.updatedAt || existing.createdAt).getTime();
      const localTime = new Date(job.updatedAt || job.createdAt).getTime();
      if (localTime > existingTime) {
        byId.set(job.id, job);
      }
    }
  }

  // Seed default system jobs only when Firestore is reachable (or explicitly skipped in local mode)
  // so a transient cold-start timeout never shadows paused/edited Firestore records with enabled defaults.
  if (options?.seedDefaults !== false && !firestoreFailed) {
    const allJobs = Array.from(byId.values());
    const defaults = buildDefaultSystemJobs();
    let seededAny = false;
    for (const def of defaults) {
      const hasKey = allJobs.some((j) => j.key === def.key || j.id === def.id);
      if (!hasKey) {
        byId.set(def.id, def);
        local.push(def);
        seededAny = true;
        if (!shouldSkipFirestore(options) && db) {
          withTimeout(
            db.collection(FIRESTORE_COLLECTION).doc(def.id).set(def),
            timeoutMs,
            "Firestore seed cron"
          ).catch((err) => noteFirestoreFailure(err));
        }
      }
    }
    if (seededAny) {
      await saveLocalCronJobs(local, options);
    }
  }

  return Array.from(byId.values());
}

async function persistJobRecord(job: CronJobRecord, options?: CronStoreOptions): Promise<void> {
  const timeoutMs = options?.firestoreTimeoutMs ?? DEFAULT_FIRESTORE_TIMEOUT_MS;

  const local = await loadLocalCronJobs(options);
  const idx = local.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    local[idx] = job;
  } else {
    local.push(job);
  }
  await saveLocalCronJobs(local, options);
  invalidateCronReadCache();

  if (!shouldSkipFirestore(options) && db) {
    try {
      await withTimeout(
        db.collection(FIRESTORE_COLLECTION).doc(job.id).set(job),
        timeoutMs,
        "Firestore save cron"
      );
      resetFirestoreCircuitBreaker();
    } catch (err: any) {
      noteFirestoreFailure(err);
      console.warn("[CronStore] Firestore save warning:", err?.message);
    }
  }
}

function validateJobType(raw?: string): CronJobType {
  const jt = (raw || "reminder").toLowerCase().trim() as CronJobType;
  if (!VALID_JOB_TYPES.includes(jt)) {
    throw new Error(
      `Invalid jobType '${raw}'. Valid types: ${VALID_JOB_TYPES.join(", ")}.`
    );
  }
  return jt;
}

function validateChannel(raw?: string): CronChannel {
  const ch = (raw || "telegram").toLowerCase().trim() as CronChannel;
  if (!VALID_CHANNELS.includes(ch)) {
    throw new Error(`Invalid channel '${raw}'. Valid channels: ${VALID_CHANNELS.join(", ")}.`);
  }
  return ch;
}

/**
 * Lists cron jobs and reminders matching optional filters.
 */
export async function listCronJobs(
  filter: CronListFilter = {},
  options?: CronStoreOptions
): Promise<CronJobRecord[]> {
  const all = await fetchAllMergedJobs(options);
  const limit = Math.min(Math.max(filter.limit || 50, 1), 200);
  const targetKey = filter.key ? normalizeKey(filter.key) : undefined;
  const query = filter.query ? filter.query.toLowerCase().trim() : undefined;

  const filtered = all.filter((job) => {
    if (!filter.includeDeleted && job.isDeleted) return false;
    if (filter.id && job.id !== filter.id) return false;
    if (targetKey && job.key !== targetKey) return false;
    if (filter.userId && job.userId !== filter.userId) return false;
    if (filter.enabled !== undefined && job.enabled !== filter.enabled) return false;
    if (filter.jobType && job.jobType !== String(filter.jobType).toLowerCase().trim()) return false;
    if (filter.scheduleType && job.scheduleType !== String(filter.scheduleType).toLowerCase().trim()) return false;
    if (query) {
      const hay = [job.id, job.key, job.title, job.message, job.jobType, job.schedule || ""]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  // Sort: enabled first, then earliest nextRunAt, then newest updatedAt
  filtered.sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    const nextA = a.nextRunAt ? new Date(a.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
    const nextB = b.nextRunAt ? new Date(b.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
    if (nextA !== nextB) return nextA - nextB;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  return filtered.slice(0, limit);
}

/**
 * Retrieves a single cron job or reminder by exact `id` or `key`.
 */
export async function getCronJob(
  idOrKey: string,
  options?: CronStoreOptions & { includeDeleted?: boolean }
): Promise<CronJobRecord | null> {
  const target = (idOrKey || "").trim();
  if (!target) return null;

  const normKey = normalizeKey(target);
  const all = await fetchAllMergedJobs(options);

  const match = all.find((j) => {
    if (!options?.includeDeleted && j.isDeleted) return false;
    return j.id === target || j.key === normKey || j.key === target.toLowerCase();
  });

  return match || null;
}

function normalizeOptionalContextSources(raw: unknown): string[] | undefined {
  if (!raw) return undefined;
  const items = Array.isArray(raw)
    ? raw.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
    : String(raw)
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

function normalizeOptionalWindow(raw: unknown): CronTimeWindow | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  return parseTimeWindow(raw);
}

function normalizeOptionalExpiresAt(
  raw: unknown,
  timezone: string,
  now: Date
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  return parseRunAtInput(String(raw), timezone, now).toISOString();
}

function applyExpiryAndComputeNext(params: {
  scheduleType: CronScheduleType;
  schedule?: string;
  intervalMinutes?: number;
  runAt?: string;
  timezone: string;
  enabled: boolean;
  activeWindow?: CronTimeWindow | null;
  quietHours?: CronTimeWindow | null;
  expiresAt?: string | null;
  fromDate: Date;
}): { enabled: boolean; nextRunAt: string | null } {
  if (!params.enabled) {
    return { enabled: false, nextRunAt: null };
  }

  let candidateIso: string | null = null;
  if (params.scheduleType === "cron" && params.schedule) {
    candidateIso = computeNextCronRun(params.schedule, params.timezone, params.fromDate, {
      activeWindow: params.activeWindow ?? undefined,
      quietHours: params.quietHours ?? undefined,
    }).toISOString();
  } else if (params.scheduleType === "interval" && params.intervalMinutes) {
    candidateIso = computeNextIntervalRun(
      params.intervalMinutes,
      params.timezone,
      params.fromDate,
      {
        activeWindow: params.activeWindow ?? undefined,
        quietHours: params.quietHours ?? undefined,
      }
    ).toISOString();
  } else if (params.scheduleType === "once" && params.runAt) {
    candidateIso = params.runAt;
  }

  if (candidateIso && params.expiresAt) {
    const candMs = new Date(candidateIso).getTime();
    const expMs = new Date(params.expiresAt).getTime();
    if (!Number.isNaN(expMs) && candMs > expMs) {
      return { enabled: false, nextRunAt: null };
    }
  }

  return { enabled: params.enabled, nextRunAt: candidateIso };
}

/**
 * Synchronizes Upstash QStash wakeup with the earliest `nextRunAt` across all enabled jobs.
 */
export async function syncCronWakeup(
  options?: CronStoreOptions
): Promise<QStashSyncResult> {
  if (options?.skipWakeupSync) {
    return { action: "unconfigured" };
  }
  const enabledJobs = await listCronJobs({ enabled: true, limit: 200 }, options);
  let earliestIso: string | null = null;
  let earliestMs = Number.MAX_SAFE_INTEGER;

  for (const j of enabledJobs) {
    if (!j.nextRunAt) continue;
    const ms = new Date(j.nextRunAt).getTime();
    if (!Number.isNaN(ms) && ms < earliestMs) {
      earliestMs = ms;
      earliestIso = j.nextRunAt;
    }
  }

  return syncQStashWakeup(earliestIso, {
    ...options?.qstashOptions,
    skipFirestore: options?.skipFirestore ?? options?.qstashOptions?.skipFirestore,
  });
}

/**
 * Creates a new recurring cron job, interval schedule, or one-shot reminder.
 */
export async function createCronJob(
  input: CreateCronJobInput,
  options?: CronStoreOptions
): Promise<{ job: CronJobRecord; updatedExisting: boolean }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const message = (input.message || "").trim();
  const jobType = validateJobType(input.jobType);
  const channel = validateChannel(
    input.channel || (jobType === "webhook" ? "webhook" : "telegram")
  );
  const timezone = validateTimezone(input.timezone || DEFAULT_CRON_TIMEZONE);
  const userId = (input.userId || config.telegramUserId).trim();

  if (!message && (jobType === "reminder" || jobType === "prompt" || jobType === "htn_task")) {
    throw new Error(`Missing required 'message' for ${jobType} job.`);
  }
  if (jobType === "webhook" && !input.webhookUrl) {
    throw new Error("Missing required 'webhookUrl' for webhook job.");
  }

  const effectiveMessage =
    message || `Scheduled ${jobType.replace(/_/g, " ")} execution`;

  let title = (input.title || "").trim();
  if (!title) {
    const firstLine = effectiveMessage.split("\n")[0].replace(/^[#*-\s]+/, "").slice(0, 72).trim();
    title = firstLine || `${jobType.toUpperCase()} Job`;
  }

  // Infer scheduleType from fields if omitted
  const hasInterval = input.interval !== undefined || input.intervalMinutes !== undefined;
  let scheduleType: CronScheduleType = input.scheduleType
    ? input.scheduleType
    : hasInterval && !input.schedule && !input.runAt
    ? "interval"
    : input.runAt && !input.schedule && !hasInterval
    ? "once"
    : "cron";

  if (scheduleType !== "cron" && scheduleType !== "once" && scheduleType !== "interval") {
    throw new Error(`Invalid scheduleType '${scheduleType}'. Expected 'cron', 'interval', or 'once'.`);
  }

  const activeWindow = normalizeOptionalWindow(input.activeWindow);
  const quietHours = normalizeOptionalWindow(input.quietHours);
  const expiresAt = normalizeOptionalExpiresAt(input.expiresAt, timezone, now);
  const contextSources = normalizeOptionalContextSources(input.contextSources);

  let normalizedSchedule: string | undefined;
  let intervalLabel: string | undefined;
  let intervalMinutes: number | undefined;
  let runAtIso: string | undefined;
  const requestedEnabled = input.enabled !== undefined ? Boolean(input.enabled) : true;

  if (scheduleType === "cron") {
    if (!input.schedule) {
      throw new Error(
        "Missing required 'schedule' (5-field cron or macro like '@daily') for recurring cron job, or provide 'interval' / 'runAt'."
      );
    }
    normalizedSchedule = validateCronExpression(input.schedule);
  } else if (scheduleType === "interval") {
    const rawInt = input.intervalMinutes ?? input.interval;
    if (rawInt === undefined || rawInt === null || rawInt === "") {
      throw new Error("Missing required 'interval' (e.g. 'every 45m', '90m', '2h') for interval job.");
    }
    intervalMinutes = parseIntervalMinutes(rawInt);
    intervalLabel =
      typeof input.interval === "string" && input.interval.trim()
        ? input.interval.trim()
        : `every ${intervalMinutes}m`;
  } else {
    if (!input.runAt) {
      throw new Error(
        "Missing required 'runAt' timestamp or offset (e.g. '+30m', 'today 18:30', ISO 8601) for one-shot reminder."
      );
    }
    const parsedRunAt = parseRunAtInput(input.runAt, timezone, now);
    runAtIso = parsedRunAt.toISOString();
  }

  const { enabled, nextRunAt } = applyExpiryAndComputeNext({
    scheduleType,
    schedule: normalizedSchedule,
    intervalMinutes,
    runAt: runAtIso,
    timezone,
    enabled: requestedEnabled,
    activeWindow,
    quietHours,
    expiresAt,
    fromDate: now,
  });

  // Handle key derivation and collision checking
  const explicitKey = input.key ? normalizeKey(input.key) : undefined;
  if (explicitKey) {
    const existing = await getCronJob(explicitKey, options);
    if (existing) {
      if (input.upsert) {
        const updated = await updateCronJob(
          existing.id,
          {
            title,
            userId,
            scheduleType,
            schedule: normalizedSchedule,
            interval: intervalLabel,
            intervalMinutes,
            runAt: runAtIso,
            timezone,
            activeWindow,
            quietHours,
            expiresAt,
            jobType,
            message: effectiveMessage,
            channel,
            contextSources: contextSources ?? null,
            condition: input.condition ?? null,
            webhookUrl: input.webhookUrl ?? null,
            webhookMethod: input.webhookMethod,
            webhookHeaders: input.webhookHeaders ?? null,
            enabled: requestedEnabled,
            maxRuns: input.maxRuns !== undefined ? input.maxRuns : existing.maxRuns,
          },
          options
        );
        return { job: updated, updatedExisting: true };
      }
      throw new Error(
        `Cron job with key '${explicitKey}' already exists (id: '${existing.id}'). Use update to modify it or pass a different key.`
      );
    }
  }

  const slugBase = normalizeKey(title).slice(0, 36) || jobType;
  const shortSuffix = crypto.randomBytes(3).toString("hex");
  const key = explicitKey || `${slugBase}_${shortSuffix}`;
  const id = `cron_${key}_${Date.now().toString(36)}`;

  const maxRuns =
    input.maxRuns !== undefined
      ? input.maxRuns
      : scheduleType === "once"
      ? 1
      : null;

  const newJob: CronJobRecord = {
    id,
    key,
    title,
    userId,
    scheduleType,
    ...(normalizedSchedule ? { schedule: normalizedSchedule } : {}),
    ...(intervalLabel ? { interval: intervalLabel, intervalMinutes } : {}),
    ...(runAtIso ? { runAt: runAtIso } : {}),
    timezone,
    ...(activeWindow !== undefined ? { activeWindow } : {}),
    ...(quietHours !== undefined ? { quietHours } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    jobType,
    message: effectiveMessage,
    channel,
    ...(contextSources ? { contextSources } : {}),
    ...(input.condition ? { condition: input.condition.trim() } : {}),
    ...(input.webhookUrl
      ? { webhookUrl: input.webhookUrl.trim(), webhookMethod: input.webhookMethod || "POST" }
      : {}),
    ...(input.webhookHeaders ? { webhookHeaders: input.webhookHeaders } : {}),
    enabled,
    systemManaged: false,
    nextRunAt,
    lastRunAt: null,
    lastRunSlot: null,
    lastStatus: null,
    lastError: null,
    runCount: 0,
    maxRuns,
    recentRuns: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await persistJobRecord(newJob, options);
  await syncCronWakeup(options).catch(() => {});
  return { job: newJob, updatedExisting: false };
}

/**
 * Updates an existing cron job or reminder by `id` or `key`.
 */
export async function updateCronJob(
  idOrKey: string,
  patch: UpdateCronJobInput,
  options?: CronStoreOptions
): Promise<CronJobRecord> {
  const existing = await getCronJob(idOrKey, options);
  if (!existing) {
    throw new Error(`Cron job or reminder '${idOrKey}' not found.`);
  }

  const now = new Date();
  const timezone = patch.timezone ? validateTimezone(patch.timezone) : existing.timezone;
  const jobType = patch.jobType ? validateJobType(patch.jobType) : existing.jobType;
  const channel = patch.channel ? validateChannel(patch.channel) : existing.channel;
  const requestedEnabled = patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
  const title = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
  const message = patch.message !== undefined ? patch.message.trim() : existing.message;
  const userId = patch.userId !== undefined ? patch.userId.trim() || existing.userId : existing.userId;

  const activeWindow =
    patch.activeWindow !== undefined ? normalizeOptionalWindow(patch.activeWindow) : existing.activeWindow;
  const quietHours =
    patch.quietHours !== undefined ? normalizeOptionalWindow(patch.quietHours) : existing.quietHours;
  const expiresAt =
    patch.expiresAt !== undefined
      ? normalizeOptionalExpiresAt(patch.expiresAt, timezone, now)
      : existing.expiresAt;
  const contextSources =
    patch.contextSources === null
      ? undefined
      : patch.contextSources !== undefined
      ? normalizeOptionalContextSources(patch.contextSources)
      : existing.contextSources;
  const condition =
    patch.condition === null
      ? null
      : patch.condition !== undefined
      ? patch.condition.trim() || null
      : existing.condition;
  const webhookUrl =
    patch.webhookUrl === null
      ? null
      : patch.webhookUrl !== undefined
      ? patch.webhookUrl.trim() || null
      : existing.webhookUrl;
  const webhookMethod = patch.webhookMethod ?? existing.webhookMethod;
  const webhookHeaders =
    patch.webhookHeaders === null
      ? null
      : patch.webhookHeaders !== undefined
      ? patch.webhookHeaders
      : existing.webhookHeaders;

  let nextKey = existing.key;
  if (patch.key !== undefined) {
    const normNewKey = normalizeKey(patch.key);
    if (normNewKey && normNewKey !== existing.key) {
      const conflict = await getCronJob(normNewKey, options);
      if (conflict && conflict.id !== existing.id) {
        throw new Error(`Cannot rename key to '${normNewKey}' because job '${conflict.id}' already uses it.`);
      }
      nextKey = normNewKey;
    }
  }

  const hasIntervalPatch = patch.interval !== undefined || patch.intervalMinutes !== undefined;
  let scheduleType: CronScheduleType = patch.scheduleType || existing.scheduleType;
  if (!patch.scheduleType) {
    if (hasIntervalPatch && !patch.schedule && !patch.runAt) scheduleType = "interval";
    else if (patch.runAt && !patch.schedule && !hasIntervalPatch) scheduleType = "once";
    else if (patch.schedule && !patch.runAt && !hasIntervalPatch) scheduleType = "cron";
  }

  let schedule = existing.schedule;
  let intervalLabel = existing.interval;
  let intervalMinutes = existing.intervalMinutes;
  let runAt = existing.runAt;

  if (scheduleType === "cron") {
    const rawExpr = patch.schedule !== undefined ? patch.schedule : existing.schedule;
    if (!rawExpr) {
      throw new Error("Cannot switch to scheduleType='cron' without a valid 'schedule' expression.");
    }
    schedule = validateCronExpression(rawExpr);
    intervalLabel = undefined;
    intervalMinutes = undefined;
    runAt = undefined;
  } else if (scheduleType === "interval") {
    const rawInt = patch.intervalMinutes ?? patch.interval ?? existing.intervalMinutes ?? existing.interval;
    if (rawInt === undefined || rawInt === null || rawInt === "") {
      throw new Error("Cannot switch to scheduleType='interval' without a valid 'interval' (e.g. 'every 45m').");
    }
    intervalMinutes = parseIntervalMinutes(rawInt);
    intervalLabel =
      typeof patch.interval === "string" && patch.interval.trim()
        ? patch.interval.trim()
        : existing.interval && patch.intervalMinutes === undefined
        ? existing.interval
        : `every ${intervalMinutes}m`;
    schedule = undefined;
    runAt = undefined;
  } else {
    const rawRunAt = patch.runAt !== undefined ? patch.runAt : existing.runAt;
    if (!rawRunAt) {
      throw new Error("Cannot set scheduleType='once' without a 'runAt' timestamp.");
    }
    const parsed = parseRunAtInput(rawRunAt, timezone, now);
    runAt = parsed.toISOString();
    schedule = undefined;
    intervalLabel = undefined;
    intervalMinutes = undefined;
  }

  const { enabled, nextRunAt } = applyExpiryAndComputeNext({
    scheduleType,
    schedule,
    intervalMinutes,
    runAt,
    timezone,
    enabled: requestedEnabled,
    activeWindow,
    quietHours,
    expiresAt,
    fromDate: now,
  });

  const maxRuns =
    patch.maxRuns !== undefined
      ? patch.maxRuns
      : scheduleType === "once" && existing.scheduleType !== "once"
      ? 1
      : existing.maxRuns;

  const updated: CronJobRecord = {
    ...existing,
    key: nextKey,
    title,
    userId,
    scheduleType,
    schedule,
    interval: intervalLabel,
    intervalMinutes,
    runAt,
    timezone,
    activeWindow,
    quietHours,
    expiresAt,
    jobType,
    message,
    channel,
    contextSources,
    condition,
    webhookUrl,
    webhookMethod,
    webhookHeaders,
    enabled,
    nextRunAt,
    maxRuns,
    updatedAt: now.toISOString(),
  };

  if (!schedule) delete updated.schedule;
  if (!intervalLabel) {
    delete updated.interval;
    delete updated.intervalMinutes;
  }
  if (!runAt) delete updated.runAt;
  if (!contextSources) delete updated.contextSources;

  await persistJobRecord(updated, options);
  await syncCronWakeup(options).catch(() => {});
  return updated;
}

/**
 * Snoozes a one-shot reminder or creates a snoozed follow-up for a recurring schedule.
 */
export async function snoozeCronJob(
  idOrKey: string,
  durationInput: string = "+15m",
  options?: CronStoreOptions
): Promise<{ job: CronJobRecord; createdFollowup: boolean }> {
  const existing = await getCronJob(idOrKey, options);
  if (!existing) {
    throw new Error(`Cron job or reminder '${idOrKey}' not found.`);
  }

  if (existing.scheduleType === "once") {
    const updated = await updateCronJob(
      existing.id,
      {
        runAt: durationInput,
        enabled: true,
      },
      options
    );
    return { job: updated, createdFollowup: false };
  }

  const { job } = await createCronJob(
    {
      title: `Snoozed: ${existing.title}`,
      userId: existing.userId,
      scheduleType: "once",
      runAt: durationInput,
      timezone: existing.timezone,
      jobType: existing.jobType === "prompt" ? "prompt" : "reminder",
      message: existing.message,
      channel: existing.channel,
      contextSources: existing.contextSources,
    },
    options
  );
  return { job, createdFollowup: true };
}

/**
 * Deletes (soft-archives by default, or hard-deletes) a cron job or reminder.
 */
export async function deleteCronJob(
  idOrKey: string,
  options?: CronStoreOptions & { hardDelete?: boolean }
): Promise<{ deleted: boolean; job?: CronJobRecord }> {
  const existing = await getCronJob(idOrKey, options);
  if (!existing) {
    return { deleted: false };
  }

  const timeoutMs = options?.firestoreTimeoutMs ?? DEFAULT_FIRESTORE_TIMEOUT_MS;

  if (options?.hardDelete) {
    const local = await loadLocalCronJobs(options);
    const remaining = local.filter((j) => j.id !== existing.id);
    await saveLocalCronJobs(remaining, options);
    invalidateCronReadCache();

    if (!shouldSkipFirestore(options) && db) {
      try {
        await withTimeout(
          db.collection(FIRESTORE_COLLECTION).doc(existing.id).delete(),
          timeoutMs,
          "Firestore delete cron"
        );
        resetFirestoreCircuitBreaker();
      } catch (err: any) {
        noteFirestoreFailure(err);
        console.warn("[CronStore] Firestore hard delete warning:", err?.message);
      }
    }
    await syncCronWakeup(options).catch(() => {});
    return { deleted: true, job: existing };
  }

  const nowIso = new Date().toISOString();
  const archived: CronJobRecord = {
    ...existing,
    enabled: false,
    nextRunAt: null,
    isDeleted: true,
    deletedAt: nowIso,
    updatedAt: nowIso,
  };

  await persistJobRecord(archived, options);
  await syncCronWakeup(options).catch(() => {});
  return { deleted: true, job: archived };
}

/**
 * Records an execution outcome, appends to `recentRuns` ring buffer, and advances `nextRunAt`.
 */
export async function recordCronExecution(
  idOrKey: string,
  outcome: {
    status: CronRunStatus;
    slotKey?: string | null;
    error?: string | null;
    now?: Date;
    advanceSchedule?: boolean;
    durationMs?: number;
    deliveredChannels?: string[];
    suppressedReason?: string | null;
    preview?: string | null;
  },
  options?: CronStoreOptions
): Promise<CronJobRecord | null> {
  const existing = await getCronJob(idOrKey, options);
  if (!existing) return null;

  const now = outcome.now || new Date();
  const nowIso = now.toISOString();
  const incrementRun = outcome.status !== "skipped";
  const newRunCount = incrementRun ? (existing.runCount || 0) + 1 : existing.runCount || 0;

  let enabled = existing.enabled;
  let nextRunAt = existing.nextRunAt;

  if (outcome.advanceSchedule !== false) {
    const reachedMaxRuns =
      incrementRun &&
      typeof existing.maxRuns === "number" &&
      existing.maxRuns > 0 &&
      newRunCount >= existing.maxRuns;

    if ((existing.scheduleType === "once" && incrementRun) || reachedMaxRuns) {
      enabled = false;
      nextRunAt = null;
    } else if (existing.enabled) {
      const next = applyExpiryAndComputeNext({
        scheduleType: existing.scheduleType,
        schedule: existing.schedule,
        intervalMinutes: existing.intervalMinutes,
        runAt: existing.runAt,
        timezone: existing.timezone,
        enabled: existing.enabled,
        activeWindow: existing.activeWindow,
        quietHours: existing.quietHours,
        expiresAt: existing.expiresAt,
        fromDate: now,
      });
      enabled = next.enabled;
      nextRunAt = next.nextRunAt;
    }
  }

  const historyEntry: CronRunHistoryEntry = {
    at: nowIso,
    status: outcome.status,
    ...(outcome.durationMs !== undefined ? { durationMs: outcome.durationMs } : {}),
    ...(outcome.deliveredChannels ? { deliveredChannels: outcome.deliveredChannels } : {}),
    ...(outcome.suppressedReason ? { suppressedReason: outcome.suppressedReason } : {}),
    ...(outcome.preview ? { preview: outcome.preview.slice(0, 180) } : {}),
    ...(outcome.error ? { error: outcome.error } : {}),
  };

  const recentRuns = [historyEntry, ...(existing.recentRuns || [])].slice(0, MAX_RECENT_RUNS);

  const updated: CronJobRecord = {
    ...existing,
    enabled,
    nextRunAt,
    lastRunAt: nowIso,
    lastRunSlot: outcome.slotKey ?? existing.lastRunSlot ?? null,
    lastStatus: outcome.status,
    lastError: outcome.error ?? null,
    runCount: newRunCount,
    recentRuns,
    updatedAt: nowIso,
  };

  await persistJobRecord(updated, options);
  if (!options?.skipWakeupSync) {
    await syncCronWakeup(options).catch(() => {});
  }
  return updated;
}
