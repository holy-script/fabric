import type { IncomingMessage, ServerResponse } from "http";
import { Bot } from "grammy";
import { db } from "../db/firestore.js";
import { config } from "../config/env.js";
import { exportSentinelReconToNotion, isNotionConfigured } from "../notion/exporter.js";
import { generateMorningBriefing } from "../bot/commands/briefing.js";
import { authenticateApiRequest, isApiTokenValid } from "../auth/api-auth.js";
import {
  listCronJobs,
  getCronJob,
  createCronJob,
  updateCronJob,
  snoozeCronJob,
  deleteCronJob,
  recordCronExecution,
  syncCronWakeup,
  type CronJobRecord,
  type CronStoreOptions,
  type CreateCronJobInput,
  type UpdateCronJobInput,
} from "../db/crons.js";
import {
  DEFAULT_CRON_TIMEZONE,
  formatLocalDateTime,
  formatTimeWindow,
  getScheduleSlotKey,
} from "../services/crons/parser.js";
import {
  getQStashConfig,
  recordQStashWakeupOutcome,
  verifyQStashSignature,
} from "../services/crons/qstash.js";
import {
  buildSentinelReportForUser,
  dispatchDueCronJobs,
  triggerCronJobNow,
  type CronDispatchOptions,
} from "../services/crons/scheduler.js";

const bot = new Bot(config.telegramToken);

export interface CronsApiOptions {
  skipAuth?: boolean;
  storeOptions?: CronStoreOptions;
  dispatchOptions?: CronDispatchOptions;
  expectedQStashUrl?: string;
  qstashSigningKeys?: { current?: string; next?: string };
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.setHeader("Content-Type", "application/json");
  res.statusCode = statusCode;
  res.end(payload);
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const preParsedRaw = (req as any).rawBody;
  if (typeof preParsedRaw === "string") return preParsedRaw;

  const preParsed = (req as any).body;
  if (preParsed !== undefined && preParsed !== null) {
    return typeof preParsed === "string" ? preParsed : JSON.stringify(preParsed);
  }

  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error("Request payload too large"));
      }
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, any>> {
  const preParsed = (req as any).body;
  if (preParsed !== undefined && preParsed !== null && typeof preParsed === "object") {
    return preParsed;
  }

  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON body");
  }
}

function decorateJob(job: CronJobRecord) {
  return {
    ...job,
    nextRunLocal: formatLocalDateTime(job.nextRunAt, job.timezone),
    lastRunLocal: job.lastRunAt ? formatLocalDateTime(job.lastRunAt, job.timezone) : null,
    activeWindowFormatted: formatTimeWindow(job.activeWindow),
    quietHoursFormatted: formatTimeWindow(job.quietHours),
  };
}

function buildCreateInputFromBody(body: Record<string, any>): CreateCronJobInput {
  return {
    key: body.key,
    title: body.title || body.name,
    userId: body.userId,
    scheduleType: body.scheduleType,
    schedule: body.schedule || body.cron,
    interval: body.interval,
    intervalMinutes: body.intervalMinutes,
    runAt: body.runAt,
    timezone: body.timezone,
    activeWindow: body.activeWindow,
    quietHours: body.quietHours,
    expiresAt: body.expiresAt,
    jobType: body.jobType,
    message: body.message ?? body.text ?? body.prompt ?? "",
    channel: body.channel,
    contextSources: body.contextSources,
    condition: body.condition,
    webhookUrl: body.webhookUrl,
    webhookMethod: body.webhookMethod,
    webhookHeaders: body.webhookHeaders,
    enabled: body.enabled,
    maxRuns: body.maxRuns,
    upsert: Boolean(body.upsert),
  };
}

function buildUpdateInputFromBody(body: Record<string, any>): UpdateCronJobInput {
  return {
    key: body.newKey,
    title: body.title ?? body.name,
    userId: body.userId,
    scheduleType: body.scheduleType,
    schedule: body.schedule ?? body.cron,
    interval: body.interval,
    intervalMinutes: body.intervalMinutes,
    runAt: body.runAt,
    timezone: body.timezone,
    activeWindow: body.activeWindow,
    quietHours: body.quietHours,
    expiresAt: body.expiresAt,
    jobType: body.jobType,
    message: body.message ?? body.text ?? body.prompt,
    channel: body.channel,
    contextSources: body.contextSources,
    condition: body.condition,
    webhookUrl: body.webhookUrl,
    webhookMethod: body.webhookMethod,
    webhookHeaders: body.webhookHeaders,
    enabled: body.enabled,
    maxRuns: body.maxRuns,
  };
}

function extractPathId(pathname: string): string | undefined {
  const match = pathname.match(/\/api\/crons\/([^/?#]+)/i);
  if (!match) return undefined;
  return decodeURIComponent(match[1]).trim() || undefined;
}

function checkManagedCronGate(
  req: IncomingMessage,
  managed: CronJobRecord | null
): { skip: boolean; reason?: string; slotKey: string } {
  const now = new Date();
  const tz = managed?.timezone || DEFAULT_CRON_TIMEZONE;
  const slotKey = managed?.nextRunAt
    ? getScheduleSlotKey(new Date(managed.nextRunAt), tz)
    : getScheduleSlotKey(now, tz);

  if (managed && !managed.enabled) {
    return {
      skip: true,
      reason: `${managed.key} is paused in Fabric Cron Manager`,
      slotKey,
    };
  }

  // Prevent double-send when automated Vercel Cron and QStash fire near the same scheduled window
  const isAutomatedVercelCron = Boolean(req.headers["x-vercel-cron"]);
  if (
    isAutomatedVercelCron &&
    managed?.lastRunSlot &&
    managed?.nextRunAt &&
    new Date(managed.nextRunAt).getTime() - now.getTime() > 6 * 3600_000
  ) {
    return {
      skip: true,
      reason: `${managed.key} already dispatched for current window (nextRunAt: ${managed.nextRunAt})`,
      slotKey,
    };
  }

  return { skip: false, slotKey };
}

export async function sentinelCronHandler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse
) {
  let slotKey = getScheduleSlotKey(new Date(), DEFAULT_CRON_TIMEZONE);
  try {
    try {
      const managed = await getCronJob("weekly_sentinel");
      const gate = checkManagedCronGate(req, managed);
      slotKey = gate.slotKey;
      if (gate.skip) {
        return sendJson(res, 200, {
          status: "skipped",
          reason: gate.reason,
        });
      }
    } catch {
      // Proceed even if metadata store check fails
    }

    const userDocs = await db.collection("userState").get();
    const results = [];

    for (const doc of userDocs.docs) {
      const userId = doc.id;
      const reconReport = await buildSentinelReportForUser(userId);

      try {
        await bot.api.sendMessage(userId, reconReport, { parse_mode: "Markdown" });
      } catch (tgErr) {
        console.error("Failed to deliver Telegram report:", tgErr);
      }

      if (isNotionConfigured()) {
        try {
          await exportSentinelReconToNotion(userId, reconReport);
        } catch (notionErr) {
          console.error("Failed to export Sentinel recon to Notion:", notionErr);
        }
      }

      results.push({ userId, status: "completed" });
    }

    await recordCronExecution("weekly_sentinel", {
      status: "ok",
      slotKey,
      error: null,
    }).catch(() => {});

    return sendJson(res, 200, { status: "ok", results });
  } catch (error: any) {
    console.error("Sentinel cron error:", error);
    await recordCronExecution("weekly_sentinel", {
      status: "error",
      error: error?.message || String(error),
    }).catch(() => {});
    return sendJson(res, 500, { error: error.message });
  }
}

export async function briefingCronHandler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse
) {
  let slotKey = getScheduleSlotKey(new Date(), DEFAULT_CRON_TIMEZONE);
  try {
    try {
      const managed = await getCronJob("morning_briefing");
      const gate = checkManagedCronGate(req, managed);
      slotKey = gate.slotKey;
      if (gate.skip) {
        const wakeup = await syncCronWakeup().catch(() => null);
        return sendJson(res, 200, {
          status: "skipped",
          reason: gate.reason,
          wakeup,
        });
      }
    } catch {
      // Proceed even if metadata store check fails
    }

    const userDocs = await db.collection("userState").get();
    const results = [];

    for (const doc of userDocs.docs) {
      const userId = doc.id;

      try {
        const briefing = await generateMorningBriefing(userId);
        try {
          await bot.api.sendMessage(userId, briefing, { parse_mode: "Markdown" });
          results.push({ userId, status: "sent" });
        } catch (tgErr) {
          results.push({ userId, status: "telegram_failed", error: String(tgErr) });
        }
      } catch (genErr) {
        results.push({ userId, status: "generation_failed", error: String(genErr) });
      }
    }

    await recordCronExecution("morning_briefing", {
      status: "ok",
      slotKey,
      error: null,
    }).catch(() => {});

    // Sweep long-horizon (>7d) jobs entering the QStash wakeup window
    const wakeup = await syncCronWakeup().catch(() => null);

    return sendJson(res, 200, {
      status: "ok",
      processedUsers: results.length,
      wakeup,
      details: results,
    });
  } catch (error: any) {
    await recordCronExecution("morning_briefing", {
      status: "error",
      error: error?.message || String(error),
    }).catch(() => {});
    return sendJson(res, 500, { error: error.message });
  }
}

/**
 * Dispatcher tick handler: `/api/cron?job=dispatch`
 * Evaluates all dynamic recurring crons, intervals, & one-shot reminders and sends due updates.
 * Accepts Upstash-Signature (QStash), Bearer/JWT, x-api-key, ?key=..., CRON_SECRET, or x-vercel-cron.
 */
export async function dispatchCronHandler(
  req: IncomingMessage & { method?: string; url?: string },
  res: ServerResponse,
  options: CronsApiOptions = {}
) {
  const host = req.headers.host || "localhost";
  const proto = (req.headers["x-forwarded-proto"] as string) || "https";
  const url = new URL(req.url || "/api/cron?job=dispatch", `${proto}://${host}`);

  const rawBody = req.method === "POST" ? await readRawBody(req).catch(() => "") : "";
  const upstashSig = (req.headers["upstash-signature"] || req.headers["Upstash-Signature"]) as
    | string
    | undefined;

  let isQStashVerified = false;
  let qstashErrorCode: string | undefined;
  if (upstashSig) {
    const qstashCheck = verifyQStashSignature({
      signature: upstashSig,
      rawBody,
      expectedUrl: options.expectedQStashUrl || getQStashConfig().callbackUrl,
      currentSigningKey: options.qstashSigningKeys?.current,
      nextSigningKey: options.qstashSigningKeys?.next,
    });
    isQStashVerified = qstashCheck.valid;
    if (!qstashCheck.valid) {
      qstashErrorCode = qstashCheck.error || "invalid_signature";
      console.warn(`[CronDispatch] QStash signature verification failed: ${qstashErrorCode}`);
      if (!options.storeOptions?.skipFirestore) {
        recordQStashWakeupOutcome({ status: "unauthorized", error: qstashErrorCode }).catch(() => {});
      }
    }
  }

  const isVercelCron = Boolean(req.headers["x-vercel-cron"]) && !process.env.CRON_SECRET;
  const isAuthed =
    options.skipAuth ||
    isQStashVerified ||
    isVercelCron ||
    authenticateApiRequest(req, url, { allowCronSecret: true });

  if (!isAuthed) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="Fabric Cron Dispatcher"');
    return sendJson(res, 401, {
      success: false,
      error:
        "Unauthorized. Provide Upstash-Signature, Bearer secret/JWT, x-api-key, ?key=..., or CRON_SECRET.",
      ...(qstashErrorCode ? { qstashError: qstashErrorCode } : {}),
    });
  }

  try {
    const dryRun = url.searchParams.get("dryRun") === "true" || url.searchParams.get("dryRun") === "1";
    const graceRaw = url.searchParams.get("graceWindowMinutes");
    const graceWindowMinutes = graceRaw ? parseInt(graceRaw, 10) : undefined;

    const summary = await dispatchDueCronJobs({
      ...options.dispatchOptions,
      storeOptions: options.storeOptions ?? options.dispatchOptions?.storeOptions,
      dryRun,
      graceWindowMinutes: Number.isFinite(graceWindowMinutes) ? graceWindowMinutes : undefined,
    });

    if (isQStashVerified && !dryRun && !options.storeOptions?.skipFirestore) {
      recordQStashWakeupOutcome({ status: "ok", error: null }).catch(() => {});
    }

    return sendJson(res, 200, {
      success: true,
      ...summary,
    });
  } catch (error: any) {
    const errMsg = error?.message || "Failed to dispatch cron jobs";
    if (isQStashVerified && !options.storeOptions?.skipFirestore) {
      recordQStashWakeupOutcome({ status: "error", error: errMsg }).catch(() => {});
    }
    return sendJson(res, 500, {
      success: false,
      error: errMsg,
    });
  }
}

/**
 * Full REST & RPC CRUD API for dynamic cron jobs and reminders (`/api/crons` and `/api/crons/:id`).
 */
export async function cronsApiHandler(
  req: IncomingMessage & { method?: string; url?: string },
  res: ServerResponse,
  options: CronsApiOptions = {}
) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, x-api-key, X-Requested-With"
  );

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const host = req.headers.host || "localhost";
  const proto = (req.headers["x-forwarded-proto"] as string) || "https";
  const url = new URL(req.url || "/api/crons", `${proto}://${host}`);

  if (!options.skipAuth && !authenticateApiRequest(req, url)) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="Fabric Cron API"');
    return sendJson(res, 401, {
      success: false,
      error: "Authentication required. Provide Authorization: Bearer <token>, Basic Auth, x-api-key, or ?key=<secret>.",
    });
  }

  const storeOptions = options.storeOptions ?? options.dispatchOptions?.storeOptions;
  const pathId = extractPathId(url.pathname);
  const rawQueryKey = url.searchParams.get("key");
  const safeQueryKey = rawQueryKey && !isApiTokenValid(rawQueryKey) ? rawQueryKey : undefined;
  const queryId =
    pathId ||
    url.searchParams.get("id") ||
    url.searchParams.get("jobKey") ||
    url.searchParams.get("cronKey") ||
    safeQueryKey;

  try {
    // ---------------------------------------------------------
    // GET /api/crons — List or Get Single Cron/Reminder
    // ---------------------------------------------------------
    if (req.method === "GET") {
      if (queryId) {
        const job = await getCronJob(queryId, storeOptions);
        if (!job) {
          return sendJson(res, 404, {
            success: false,
            error: `Cron job or reminder '${queryId}' not found.`,
          });
        }
        return sendJson(res, 200, {
          success: true,
          job: decorateJob(job),
        });
      }

      const enabledParam = url.searchParams.get("enabled");
      const enabled =
        enabledParam === "true" || enabledParam === "1"
          ? true
          : enabledParam === "false" || enabledParam === "0"
          ? false
          : undefined;

      const jobs = await listCronJobs(
        {
          enabled,
          jobType: url.searchParams.get("jobType") || undefined,
          scheduleType: url.searchParams.get("scheduleType") || undefined,
          userId: url.searchParams.get("userId") || undefined,
          query: url.searchParams.get("q") || url.searchParams.get("query") || undefined,
          includeDeleted: url.searchParams.get("includeDeleted") === "true",
          limit: url.searchParams.get("limit")
            ? parseInt(url.searchParams.get("limit")!, 10)
            : undefined,
        },
        storeOptions
      );

      return sendJson(res, 200, {
        success: true,
        count: jobs.length,
        timezone: DEFAULT_CRON_TIMEZONE,
        jobs: jobs.map(decorateJob),
      });
    }

    // ---------------------------------------------------------
    // POST /api/crons — Create or RPC Action Dispatcher
    // ---------------------------------------------------------
    if (req.method === "POST") {
      let body: Record<string, any> = {};
      try {
        body = await readJsonBody(req);
      } catch (err: any) {
        return sendJson(res, 400, { success: false, error: err.message });
      }

      const action = String(
        body.action || url.searchParams.get("action") || "create"
      )
        .toLowerCase()
        .trim();

      const targetId = queryId || body.id || body.target || body.key;

      switch (action) {
        case "list": {
          const jobs = await listCronJobs(
            {
              enabled: body.enabled,
              jobType: body.jobType,
              scheduleType: body.scheduleType,
              userId: body.userId,
              query: body.query,
              limit: body.limit,
            },
            storeOptions
          );
          return sendJson(res, 200, {
            success: true,
            action: "list",
            count: jobs.length,
            jobs: jobs.map(decorateJob),
          });
        }

        case "get": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' for get action." });
          }
          const job = await getCronJob(String(targetId), storeOptions);
          if (!job) {
            return sendJson(res, 404, { success: false, error: `Cron job '${targetId}' not found.` });
          }
          return sendJson(res, 200, { success: true, action: "get", job: decorateJob(job) });
        }

        case "create": {
          try {
            const { job, updatedExisting } = await createCronJob(
              buildCreateInputFromBody(body),
              storeOptions
            );
            return sendJson(res, updatedExisting ? 200 : 201, {
              success: true,
              action: updatedExisting ? "update" : "create",
              updatedExisting,
              job: decorateJob(job),
            });
          } catch (err: any) {
            const msg = err?.message || "Invalid cron job payload";
            const status = msg.includes("already exists") ? 409 : 400;
            return sendJson(res, status, { success: false, error: msg });
          }
        }

        case "update": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to update." });
          }
          try {
            const job = await updateCronJob(
              String(targetId),
              buildUpdateInputFromBody(body),
              storeOptions
            );
            return sendJson(res, 200, { success: true, action: "update", job: decorateJob(job) });
          } catch (err: any) {
            const msg = err?.message || "Update failed";
            const status = msg.includes("not found") ? 404 : 400;
            return sendJson(res, status, { success: false, error: msg });
          }
        }

        case "snooze": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to snooze." });
          }
          try {
            const duration = String(body.duration || body.runAt || "+15m").trim();
            const snoozed = await snoozeCronJob(String(targetId), duration, storeOptions);
            return sendJson(res, 200, {
              success: true,
              action: "snooze",
              createdFollowup: snoozed.createdFollowup,
              job: decorateJob(snoozed.job),
            });
          } catch (err: any) {
            const msg = err?.message || "Snooze failed";
            return sendJson(res, msg.includes("not found") ? 404 : 400, { success: false, error: msg });
          }
        }

        case "pause":
        case "disable": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: `Missing 'id' or 'key' to ${action}.` });
          }
          try {
            const job = await updateCronJob(String(targetId), { enabled: false }, storeOptions);
            return sendJson(res, 200, { success: true, action, job: decorateJob(job) });
          } catch (err: any) {
            return sendJson(res, 404, { success: false, error: err.message });
          }
        }

        case "resume":
        case "enable": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: `Missing 'id' or 'key' to ${action}.` });
          }
          try {
            const job = await updateCronJob(String(targetId), { enabled: true }, storeOptions);
            return sendJson(res, 200, { success: true, action, job: decorateJob(job) });
          } catch (err: any) {
            const msg = err?.message || "Enable failed";
            return sendJson(res, msg.includes("not found") ? 404 : 400, { success: false, error: msg });
          }
        }

        case "toggle": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to toggle." });
          }
          const existing = await getCronJob(String(targetId), storeOptions);
          if (!existing) {
            return sendJson(res, 404, { success: false, error: `Cron job '${targetId}' not found.` });
          }
          const job = await updateCronJob(existing.id, { enabled: !existing.enabled }, storeOptions);
          return sendJson(res, 200, { success: true, action: "toggle", job: decorateJob(job) });
        }

        case "delete":
        case "remove": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to delete." });
          }
          const resDel = await deleteCronJob(String(targetId), {
            ...storeOptions,
            hardDelete: Boolean(body.hardDelete),
          });
          if (!resDel.deleted) {
            return sendJson(res, 404, { success: false, error: `Cron job '${targetId}' not found.` });
          }
          return sendJson(res, 200, {
            success: true,
            action: "delete",
            deleted: true,
            job: resDel.job ? decorateJob(resDel.job) : undefined,
          });
        }

        case "trigger":
        case "run": {
          if (!targetId) {
            return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to trigger." });
          }
          try {
            const result = await triggerCronJobNow(String(targetId), {
              ...options.dispatchOptions,
              storeOptions,
              dryRun: Boolean(body.dryRun),
            });
            return sendJson(res, 200, { success: true, action: "trigger", result });
          } catch (err: any) {
            const msg = err?.message || "Trigger failed";
            return sendJson(res, msg.includes("not found") ? 404 : 500, { success: false, error: msg });
          }
        }

        case "dispatch": {
          const summary = await dispatchDueCronJobs({
            ...options.dispatchOptions,
            storeOptions,
            dryRun: Boolean(body.dryRun),
          });
          return sendJson(res, 200, { success: true, action: "dispatch", ...summary });
        }

        case "sync":
        case "sync_wakeup": {
          const wakeup = await syncCronWakeup(storeOptions);
          return sendJson(res, 200, { success: true, action: "sync_wakeup", wakeup });
        }

        default:
          return sendJson(res, 400, {
            success: false,
            error: `Unknown action '${action}'. Supported: list, get, create, update, snooze, delete, pause, resume, toggle, trigger, dispatch, sync_wakeup.`,
          });
      }
    }

    // ---------------------------------------------------------
    // PUT / PATCH /api/crons — Update Existing Cron/Reminder
    // ---------------------------------------------------------
    if (req.method === "PUT" || req.method === "PATCH") {
      let body: Record<string, any> = {};
      try {
        body = await readJsonBody(req);
      } catch (err: any) {
        return sendJson(res, 400, { success: false, error: err.message });
      }

      const targetId = queryId || body.id || body.key;
      if (!targetId) {
        return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to update." });
      }

      try {
        const job = await updateCronJob(
          String(targetId),
          buildUpdateInputFromBody(body),
          storeOptions
        );
        return sendJson(res, 200, { success: true, action: "update", job: decorateJob(job) });
      } catch (err: any) {
        const msg = err?.message || "Update failed";
        return sendJson(res, msg.includes("not found") ? 404 : 400, { success: false, error: msg });
      }
    }

    // ---------------------------------------------------------
    // DELETE /api/crons — Delete Cron/Reminder
    // ---------------------------------------------------------
    if (req.method === "DELETE") {
      let body: Record<string, any> = {};
      try {
        body = await readJsonBody(req);
      } catch {
        // Optional body on DELETE
      }
      const targetId = queryId || body.id || body.key;
      if (!targetId) {
        return sendJson(res, 400, { success: false, error: "Missing 'id' or 'key' to delete." });
      }

      const hardDelete =
        url.searchParams.get("hard") === "true" ||
        url.searchParams.get("hardDelete") === "true" ||
        Boolean(body.hardDelete);

      const resDel = await deleteCronJob(String(targetId), { ...storeOptions, hardDelete });
      if (!resDel.deleted) {
        return sendJson(res, 404, { success: false, error: `Cron job '${targetId}' not found.` });
      }

      return sendJson(res, 200, {
        success: true,
        action: "delete",
        deleted: true,
        job: resDel.job ? decorateJob(resDel.job) : undefined,
      });
    }

    return sendJson(res, 405, { success: false, error: `Method '${req.method}' not allowed` });
  } catch (err: any) {
    console.error("[CronsAPI] Error:", err);
    return sendJson(res, 500, {
      success: false,
      error: err?.message || "Internal cron API error",
    });
  }
}
