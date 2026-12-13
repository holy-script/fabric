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
import { db } from "./firestore.js";
import { config } from "../config/env.js";
import {
  DEFAULT_CRON_TIMEZONE,
  computeNextCronRun,
  parseRunAtInput,
  validateCronExpression,
  validateTimezone,
} from "../services/crons/parser.js";

export type CronScheduleType = "cron" | "once";

export type CronJobType =
  | "reminder"
  | "briefing"
  | "sentinel"
  | "consolidation"
  | "heartbeat_dawn"
  | "heartbeat_midday"
  | "heartbeat_twilight"
  | "prompt";

export type CronChannel = "telegram" | "sms" | "both";
export type CronRunStatus = "ok" | "error" | "skipped";

export interface CronJobRecord {
  id: string;
  key: string;
  title: string;
  userId: string;
  scheduleType: CronScheduleType;
  schedule?: string;
  runAt?: string;
  timezone: string;
  jobType: CronJobType;
  message: string;
  channel: CronChannel;
  enabled: boolean;
  systemManaged?: boolean;
  nextRunAt: string | null;
  lastRunAt?: string | null;
  lastRunSlot?: string | null;
  lastStatus?: CronRunStatus | null;
  lastError?: string | null;
  runCount: number;
  maxRuns?: number | null;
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
  runAt?: string;
  timezone?: string;
  jobType?: CronJobType;
  message: string;
  channel?: CronChannel;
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
  runAt?: string;
  timezone?: string;
  jobType?: CronJobType;
  message?: string;
  channel?: CronChannel;
  enabled?: boolean;
  maxRuns?: number | null;
}

const FIRESTORE_COLLECTION = "fabric_crons";
const DEFAULT_FIRESTORE_TIMEOUT_MS = 1500;
let firestoreCooldownUntil = 0;

function isFirestoreInCooldown(): boolean {
  return Date.now() < firestoreCooldownUntil;
}

function noteFirestoreFailure(err: any): void {
  const msg = String(err?.message || err || "").toLowerCase();
  if (
    msg.includes("timed out") ||
    msg.includes("proxy") ||
    msg.includes("unavailable") ||
    msg.includes("econnrefused") ||
    msg.includes("network")
  ) {
    firestoreCooldownUntil = Date.now() + 15_000;
  }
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
];

export const VALID_CHANNELS: CronChannel[] = ["telegram", "sms", "both"];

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
  const defaultUserId = config.telegramUserId || "1131646846";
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

  if (!options?.skipFirestore && db && !isFirestoreInCooldown()) {
    try {
      const snap = await withTimeout(
        db.collection(FIRESTORE_COLLECTION).get(),
        timeoutMs,
        "Firestore cron fetch"
      );
      firestoreCooldownUntil = 0;
      snap.forEach((doc) => {
        const data = doc.data() as CronJobRecord;
        if (data && data.id) {
          byId.set(data.id, data);
        }
      });
    } catch (err: any) {
      noteFirestoreFailure(err);
      console.warn("[CronStore] Firestore fetch warning, using local store:", err?.message);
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

  // Seed default system jobs if none exist for those keys yet (preserving deleted/edited records)
  if (options?.seedDefaults !== false) {
    const allJobs = Array.from(byId.values());
    const defaults = buildDefaultSystemJobs();
    let seededAny = false;
    for (const def of defaults) {
      const hasKey = allJobs.some((j) => j.key === def.key || j.id === def.id);
      if (!hasKey) {
        byId.set(def.id, def);
        local.push(def);
        seededAny = true;
        if (!options?.skipFirestore && db && !isFirestoreInCooldown()) {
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

  if (!options?.skipFirestore && db && !isFirestoreInCooldown()) {
    try {
      await withTimeout(
        db.collection(FIRESTORE_COLLECTION).doc(job.id).set(job),
        timeoutMs,
        "Firestore save cron"
      );
      firestoreCooldownUntil = 0;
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

/**
 * Creates a new recurring cron job or one-shot reminder.
 */
export async function createCronJob(
  input: CreateCronJobInput,
  options?: CronStoreOptions
): Promise<{ job: CronJobRecord; updatedExisting: boolean }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const message = (input.message || "").trim();
  const jobType = validateJobType(input.jobType);
  const channel = validateChannel(input.channel);
  const timezone = validateTimezone(input.timezone || DEFAULT_CRON_TIMEZONE);
  const userId = (input.userId || config.telegramUserId || "1131646846").trim();

  if (!message && jobType === "reminder") {
    throw new Error("Missing required 'message' for reminder job.");
  }
  if (!message && jobType === "prompt") {
    throw new Error("Missing required 'message' (prompt text) for prompt job.");
  }

  const effectiveMessage =
    message || `Scheduled ${jobType.replace(/_/g, " ")} execution`;

  let title = (input.title || "").trim();
  if (!title) {
    const firstLine = effectiveMessage.split("\n")[0].replace(/^[#*-\s]+/, "").slice(0, 72).trim();
    title = firstLine || `${jobType.toUpperCase()} Job`;
  }

  // Infer scheduleType from fields if omitted
  let scheduleType: CronScheduleType = input.scheduleType
    ? input.scheduleType
    : input.runAt && !input.schedule
    ? "once"
    : "cron";

  if (scheduleType !== "cron" && scheduleType !== "once") {
    throw new Error(`Invalid scheduleType '${scheduleType}'. Expected 'cron' or 'once'.`);
  }

  let normalizedSchedule: string | undefined;
  let runAtIso: string | undefined;
  let nextRunAt: string | null = null;
  const enabled = input.enabled !== undefined ? Boolean(input.enabled) : true;

  if (scheduleType === "cron") {
    if (!input.schedule) {
      throw new Error(
        "Missing required 'schedule' (5-field cron or macro like '@daily') for recurring cron job, or provide 'runAt' for a one-shot reminder."
      );
    }
    normalizedSchedule = validateCronExpression(input.schedule);
    nextRunAt = enabled ? computeNextCronRun(normalizedSchedule, timezone, now).toISOString() : null;
  } else {
    if (!input.runAt) {
      throw new Error("Missing required 'runAt' timestamp or offset (e.g. '+30m', 'today 18:30', ISO 8601) for one-shot reminder.");
    }
    const parsedRunAt = parseRunAtInput(input.runAt, timezone, now);
    runAtIso = parsedRunAt.toISOString();
    nextRunAt = enabled ? runAtIso : null;
  }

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
            runAt: runAtIso,
            timezone,
            jobType,
            message: effectiveMessage,
            channel,
            enabled,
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
    ...(runAtIso ? { runAt: runAtIso } : {}),
    timezone,
    jobType,
    message: effectiveMessage,
    channel,
    enabled,
    systemManaged: false,
    nextRunAt,
    lastRunAt: null,
    lastRunSlot: null,
    lastStatus: null,
    lastError: null,
    runCount: 0,
    maxRuns,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await persistJobRecord(newJob, options);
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
  const enabled = patch.enabled !== undefined ? Boolean(patch.enabled) : existing.enabled;
  const title = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
  const message = patch.message !== undefined ? patch.message.trim() : existing.message;
  const userId = patch.userId !== undefined ? patch.userId.trim() || existing.userId : existing.userId;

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

  let scheduleType: CronScheduleType = patch.scheduleType || existing.scheduleType;
  if (!patch.scheduleType) {
    if (patch.runAt && !patch.schedule) scheduleType = "once";
    else if (patch.schedule && !patch.runAt) scheduleType = "cron";
  }

  let schedule = existing.schedule;
  let runAt = existing.runAt;
  let nextRunAt: string | null = existing.nextRunAt;

  if (scheduleType === "cron") {
    const rawExpr = patch.schedule !== undefined ? patch.schedule : existing.schedule;
    if (!rawExpr) {
      throw new Error("Cannot switch to scheduleType='cron' without a valid 'schedule' expression.");
    }
    schedule = validateCronExpression(rawExpr);
    runAt = undefined;
    nextRunAt = enabled ? computeNextCronRun(schedule, timezone, now).toISOString() : null;
  } else {
    const rawRunAt = patch.runAt !== undefined ? patch.runAt : existing.runAt;
    if (!rawRunAt) {
      throw new Error("Cannot set scheduleType='once' without a 'runAt' timestamp.");
    }
    const parsed = parseRunAtInput(rawRunAt, timezone, now);
    runAt = parsed.toISOString();
    schedule = undefined;
    nextRunAt = enabled ? runAt : null;
  }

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
    runAt,
    timezone,
    jobType,
    message,
    channel,
    enabled,
    nextRunAt,
    maxRuns,
    updatedAt: now.toISOString(),
  };

  if (!schedule) delete updated.schedule;
  if (!runAt) delete updated.runAt;

  await persistJobRecord(updated, options);
  return updated;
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

    if (!options?.skipFirestore && db && !isFirestoreInCooldown()) {
      try {
        await withTimeout(
          db.collection(FIRESTORE_COLLECTION).doc(existing.id).delete(),
          timeoutMs,
          "Firestore delete cron"
        );
        firestoreCooldownUntil = 0;
      } catch (err: any) {
        noteFirestoreFailure(err);
        console.warn("[CronStore] Firestore hard delete warning:", err?.message);
      }
    }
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
  return { deleted: true, job: archived };
}

/**
 * Records an execution outcome and advances `nextRunAt` (or disables one-shot/maxRuns jobs).
 */
export async function recordCronExecution(
  idOrKey: string,
  outcome: {
    status: CronRunStatus;
    slotKey?: string | null;
    error?: string | null;
    now?: Date;
    advanceSchedule?: boolean;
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
    } else if (existing.schedule && existing.enabled) {
      nextRunAt = computeNextCronRun(existing.schedule, existing.timezone, now).toISOString();
    }
  }

  const updated: CronJobRecord = {
    ...existing,
    enabled,
    nextRunAt,
    lastRunAt: nowIso,
    lastRunSlot: outcome.slotKey ?? existing.lastRunSlot ?? null,
    lastStatus: outcome.status,
    lastError: outcome.error ?? null,
    runCount: newRunCount,
    updatedAt: nowIso,
  };

  await persistJobRecord(updated, options);
  return updated;
}
