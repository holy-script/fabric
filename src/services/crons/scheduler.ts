/**
 * Fabric OS — Dynamic Cron & Reminder Dispatcher Engine
 *
 * Evaluates due recurring cron jobs and one-shot reminders, executes their
 * payloads (custom reminders, Morning Briefing, Sentinel audit, Nightly
 * Consolidation, Chronos Heartbeat phases, or AI prompts), delivers across
 * Telegram and/or SMS, and updates execution state idempotently.
 */

import { Bot } from "grammy";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { config } from "../../config/env.js";
import {
  listCronJobs,
  getCronJob,
  recordCronExecution,
  type CronJobRecord,
  type CronStoreOptions,
} from "../../db/crons.js";
import { db, getRecentTrades, getUserState } from "../../db/firestore.js";
import { generateMorningBriefing } from "../../bot/commands/briefing.js";
import { exportSentinelReconToNotion, isNotionConfigured } from "../../notion/exporter.js";
import { runNightlyConsolidation } from "../../ai/consolidation.js";
import {
  sendDawnBriefing,
  sendMiddayReset,
  sendTwilightSettle,
} from "../heartbeat.js";
import { SMSClient } from "../sms/client.js";
import {
  formatLocalDateTime,
  getScheduleSlotKey,
} from "./parser.js";

export type TelegramSender = (userId: string, text: string) => Promise<void>;
export type SmsSender = (to: string, text: string) => Promise<void>;
export type PromptGenerator = (prompt: string, job: CronJobRecord) => Promise<string>;

export interface CronDispatchOptions {
  now?: Date;
  dryRun?: boolean;
  graceWindowMinutes?: number;
  storeOptions?: CronStoreOptions;
  bot?: Bot | { api: Bot["api"] };
  telegramSender?: TelegramSender;
  smsSender?: SmsSender;
  promptGenerator?: PromptGenerator;
  manualTrigger?: boolean;
  /** Skip updating nextRunAt/enabled when manually test-firing */
  preserveScheduleOnManual?: boolean;
}

export interface CronExecutionResult {
  jobId: string;
  key: string;
  title: string;
  jobType: string;
  status: "ok" | "error" | "skipped";
  deliveredChannels: string[];
  outputPreview?: string;
  error?: string;
  dryRun?: boolean;
}

export interface CronDispatchSummary {
  timestamp: string;
  checkedCount: number;
  dueCount: number;
  executedCount: number;
  skippedCount: number;
  failedCount: number;
  results: CronExecutionResult[];
}

const SENTINEL_AUDIT_PROMPT = `
You are the Sentinel Agent for "The Fabric" 4F Meta-OS.
Your purpose is to conduct a weekly reconnaissance audit of the user's currency trades and protect them from cognitive burnout and behavioral malware.

Analyze the 7-day trade logs and cumulative telemetry:
1. "Malware Detection": Did any routine or project consume significantly more Focus than planned, or consistently yield negative energy deltas?
2. "Capability Return": What was the highest-leverage Fact or artifact acquired this week?
3. "Aristotelian Calibration": Is the user drifting into excess (overwork, obsessive coding) or deficiency (sedentary desk lock, 0 creative play)?
4. "Recommendation": Give exactly ONE concrete, actionable adjustment for next week.

Format your output in clean Telegram Markdown with sections:
🛡️ *SENTINEL WEEKLY RECON*
📊 *Weekly Telemetry Summary*
🎯 *7-Day Audit Findings*
⚔️ *Prescribed Adjustment*
`;

let cachedBot: Bot | null = null;
function getDefaultBot(): Bot {
  if (!cachedBot) {
    cachedBot = new Bot(config.telegramToken);
  }
  return cachedBot;
}

/**
 * Sends a message to Telegram with Markdown-to-plain-text fallback so formatting issues never drop alerts.
 */
export async function safeSendTelegram(
  bot: Bot | { api: Bot["api"] },
  userId: string,
  text: string
): Promise<void> {
  try {
    await bot.api.sendMessage(userId, text, {
      parse_mode: "Markdown",
      link_preview_options: { is_disabled: true },
    });
  } catch (err: any) {
    console.warn(`[CronScheduler] Markdown send failed for ${userId}, falling back to plain text:`, err?.message);
    const plain = text.replace(/[*_`\[\]()]/g, "");
    await bot.api.sendMessage(userId, plain, {
      link_preview_options: { is_disabled: true },
    });
  }
}

/**
 * Generates the weekly Sentinel Reconnaissance audit report for a user.
 */
export async function buildSentinelReportForUser(userId: string): Promise<string> {
  const state = await getUserState(userId);
  const trades = await getRecentTrades(userId, 50);

  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const weeklyTrades = trades.filter((t) => new Date(t.timestamp) >= oneWeekAgo);

  const weeklyFocus = weeklyTrades.reduce((acc, t) => acc + (t.focusActualHours || 0), 0);
  const weeklyEnergyDelta = weeklyTrades.reduce((acc, t) => acc + (t.energyDelta || 0), 0);
  const weeklyFacts = weeklyTrades.filter((t) => t.factsYield).map((t) => t.factsYield);

  const contextText = `User Telemetry (7 Days):
- Total Weekly Focus: ${weeklyFocus}h
- Cumulative Energy Delta: ${weeklyEnergyDelta}
- Trades Recorded: ${weeklyTrades.length}
- Facts Acquired: ${weeklyFacts.join("; ")}
- Current Golden Means: ${JSON.stringify(state?.goldenMeans || {})}`;

  let reconReport = "";
  try {
    const genAI = new GoogleGenerativeAI(config.geminiApiKey);
    const model = genAI.getGenerativeModel({
      model: process.env.FABRIC_GEMINI_MODEL || "gemini-2.5-flash",
    });
    const response = await model.generateContent([
      { text: SENTINEL_AUDIT_PROMPT },
      { text: contextText },
    ]);
    reconReport = response.response.text();
  } catch (geminiErr) {
    console.error("[CronScheduler] Gemini Sentinel Recon failed:", geminiErr);
    reconReport = `🛡️ *SENTINEL WEEKLY RECON*\n\nUnable to generate full AI audit. Logged ${weeklyTrades.length} trades with ${weeklyFocus}h focus.`;
  }

  return reconReport;
}

async function defaultPromptGenerator(promptText: string, job: CronJobRecord): Promise<string> {
  const genAI = new GoogleGenerativeAI(config.geminiApiKey);
  const model = genAI.getGenerativeModel({
    model: process.env.FABRIC_GEMINI_MODEL || "gemini-2.5-flash",
  });
  const sys = `You are Fabric OS's autonomous scheduled agent executing cron job "${job.title}" (${job.timezone}). Keep the output crisp, high-signal, and formatted cleanly in Telegram Markdown.`;
  const res = await model.generateContent([{ text: sys }, { text: promptText }]);
  return res.response.text().trim();
}

function stripMarkdownForSms(text: string): string {
  return text.replace(/[*_`~]/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function formatReminderMessage(job: CronJobRecord, now: Date): string {
  const scheduleSummary =
    job.scheduleType === "once"
      ? "One-shot Reminder"
      : `Cron: \`${job.schedule}\``;
  const localNow = formatLocalDateTime(now, job.timezone);

  return (
    `⏰ *FABRIC REMINDER*\n` +
    `*${job.title}*\n\n` +
    `${job.message}\n\n` +
    `_${scheduleSummary} • ${localNow}_`
  );
}

/**
 * Executes a single cron job or reminder and updates its execution tracking state.
 */
export async function executeCronJob(
  job: CronJobRecord,
  options: CronDispatchOptions = {}
): Promise<CronExecutionResult> {
  const now = options.now || new Date();
  const bot = options.bot || getDefaultBot();
  const telegramSender: TelegramSender =
    options.telegramSender ||
    (async (uid, text) => safeSendTelegram(bot, uid, text));
  const smsSender: SmsSender =
    options.smsSender ||
    (async (to, text) => {
      const client = new SMSClient();
      const res = await client.sendWithFallback(to, text);
      if (!res.success) {
        throw new Error(res.error || "SMS delivery failed");
      }
    });
  const promptGen: PromptGenerator = options.promptGenerator || defaultPromptGenerator;

  const slotKey =
    job.scheduleType === "once"
      ? `once:${job.runAt || job.nextRunAt || job.id}`
      : getScheduleSlotKey(
          job.nextRunAt && !options.manualTrigger ? new Date(job.nextRunAt) : now,
          job.timezone
        );

  const deliveredChannels: string[] = [];

  try {
    let telegramText = "";
    let smsText = "";
    let alreadySentViaHeartbeatHelper = false;

    switch (job.jobType) {
      case "reminder": {
        telegramText = formatReminderMessage(job, now);
        smsText = `[Fabric Reminder] ${job.title}: ${job.message}`;
        break;
      }

      case "briefing": {
        telegramText = await generateMorningBriefing(job.userId);
        smsText = stripMarkdownForSms(telegramText).slice(0, 480);
        break;
      }

      case "sentinel": {
        telegramText = await buildSentinelReportForUser(job.userId);
        smsText = stripMarkdownForSms(telegramText).slice(0, 480);
        if (!options.dryRun && isNotionConfigured()) {
          try {
            await exportSentinelReconToNotion(job.userId, telegramText);
          } catch (notionErr) {
            console.warn("[CronScheduler] Failed to export Sentinel recon to Notion:", notionErr);
          }
        }
        break;
      }

      case "consolidation": {
        const result = await runNightlyConsolidation({ userId: job.userId });
        telegramText = result.morningBriefing.telegramMarkdown;
        smsText = result.morningBriefing.smsText;
        break;
      }

      case "heartbeat_dawn": {
        if (!options.dryRun && !options.telegramSender) {
          await sendDawnBriefing(bot, job.userId);
          alreadySentViaHeartbeatHelper = true;
          deliveredChannels.push("telegram");
        }
        telegramText = `🌅 *Chronos Dawn Briefing* dispatched for \`${job.userId}\`.`;
        smsText = `Fabric Dawn Briefing dispatched.`;
        break;
      }

      case "heartbeat_midday": {
        if (!options.dryRun && !options.telegramSender) {
          await sendMiddayReset(bot, job.userId);
          alreadySentViaHeartbeatHelper = true;
          deliveredChannels.push("telegram");
        }
        telegramText = `☀️ *Chronos Midday Vitality Reset* dispatched for \`${job.userId}\`.`;
        smsText = `Fabric Midday Vitality Reset dispatched.`;
        break;
      }

      case "heartbeat_twilight": {
        if (!options.dryRun && !options.telegramSender) {
          await sendTwilightSettle(bot, job.userId);
          alreadySentViaHeartbeatHelper = true;
          deliveredChannels.push("telegram");
        }
        telegramText = `🌙 *Chronos Twilight Settle* dispatched for \`${job.userId}\`.`;
        smsText = `Fabric Twilight Settle dispatched.`;
        break;
      }

      case "prompt": {
        const generated = await promptGen(job.message, job);
        telegramText = `🤖 *${job.title}*\n\n${generated}`;
        smsText = `[${job.title}] ${stripMarkdownForSms(generated)}`.slice(0, 480);
        break;
      }

      default:
        throw new Error(`Unsupported jobType '${job.jobType}'`);
    }

    if (!options.dryRun) {
      if ((job.channel === "telegram" || job.channel === "both") && !alreadySentViaHeartbeatHelper) {
        await telegramSender(job.userId, telegramText);
        deliveredChannels.push("telegram");
      }

      if (job.channel === "sms" || job.channel === "both") {
        const targetPhone = process.env.OPERATOR_PHONE_NUMBER || "+10000000000";
        await smsSender(targetPhone, smsText || stripMarkdownForSms(telegramText));
        deliveredChannels.push("sms");
      }

      await recordCronExecution(
        job.id,
        {
          status: "ok",
          slotKey: options.manualTrigger ? job.lastRunSlot : slotKey,
          error: null,
          now,
          advanceSchedule: options.manualTrigger ? !options.preserveScheduleOnManual : true,
        },
        options.storeOptions
      );
    }

    return {
      jobId: job.id,
      key: job.key,
      title: job.title,
      jobType: job.jobType,
      status: "ok",
      deliveredChannels,
      outputPreview: telegramText.slice(0, 320),
      dryRun: Boolean(options.dryRun),
    };
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    if (!options.dryRun) {
      await recordCronExecution(
        job.id,
        {
          status: "error",
          slotKey: options.manualTrigger ? job.lastRunSlot : slotKey,
          error: errMsg,
          now,
          advanceSchedule: options.manualTrigger ? false : true,
        },
        options.storeOptions
      );
    }
    return {
      jobId: job.id,
      key: job.key,
      title: job.title,
      jobType: job.jobType,
      status: "error",
      deliveredChannels,
      error: errMsg,
      dryRun: Boolean(options.dryRun),
    };
  }
}

/**
 * Triggers a specific job by `id` or `key` immediately on demand.
 */
export async function triggerCronJobNow(
  idOrKey: string,
  options: CronDispatchOptions = {}
): Promise<CronExecutionResult> {
  const job = await getCronJob(idOrKey, options.storeOptions);
  if (!job) {
    throw new Error(`Cron job or reminder '${idOrKey}' not found.`);
  }
  return executeCronJob(job, {
    ...options,
    manualTrigger: true,
    preserveScheduleOnManual: options.preserveScheduleOnManual ?? true,
  });
}

/**
 * Evaluates all enabled cron jobs and one-shot reminders, executing any whose `nextRunAt <= now`.
 * Uses `lastRunSlot` deduplication so repeated ticks within the same slot never double-send.
 */
export async function dispatchDueCronJobs(
  options: CronDispatchOptions = {}
): Promise<CronDispatchSummary> {
  const now = options.now || new Date();
  const nowMs = now.getTime();
  const recurringGraceMs = (options.graceWindowMinutes ?? 120) * 60_000;
  const onceGraceMs = Math.max(recurringGraceMs, 24 * 60 * 60_000);

  const enabledJobs = await listCronJobs({ enabled: true, limit: 200 }, options.storeOptions);
  const results: CronExecutionResult[] = [];
  let dueCount = 0;
  let executedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const job of enabledJobs) {
    if (!job.nextRunAt) continue;
    const nextRunMs = new Date(job.nextRunAt).getTime();
    if (Number.isNaN(nextRunMs) || nextRunMs > nowMs) {
      continue;
    }

    dueCount++;
    const slotKey =
      job.scheduleType === "once"
        ? `once:${job.runAt || job.nextRunAt || job.id}`
        : getScheduleSlotKey(new Date(nextRunMs), job.timezone);

    // Idempotent slot guard
    if (job.lastRunSlot === slotKey) {
      skippedCount++;
      results.push({
        jobId: job.id,
        key: job.key,
        title: job.title,
        jobType: job.jobType,
        status: "skipped",
        deliveredChannels: [],
        outputPreview: `Already executed for slot ${slotKey}`,
      });
      continue;
    }

    // Stale overdue guard (fast-forward old missed cron slots instead of blasting stale runs)
    const maxGrace = job.scheduleType === "once" ? onceGraceMs : recurringGraceMs;
    if (nowMs - nextRunMs > maxGrace && job.scheduleType === "cron") {
      skippedCount++;
      if (!options.dryRun) {
        await recordCronExecution(
          job.id,
          {
            status: "skipped",
            slotKey,
            error: `Skipped stale window (${Math.round((nowMs - nextRunMs) / 60000)}m overdue); advanced to next run`,
            now,
            advanceSchedule: true,
          },
          options.storeOptions
        );
      }
      results.push({
        jobId: job.id,
        key: job.key,
        title: job.title,
        jobType: job.jobType,
        status: "skipped",
        deliveredChannels: [],
        outputPreview: "Skipped stale overdue window and fast-forwarded schedule",
      });
      continue;
    }

    const res = await executeCronJob(job, { ...options, now });
    results.push(res);
    if (res.status === "ok") executedCount++;
    else if (res.status === "skipped") skippedCount++;
    else failedCount++;
  }

  return {
    timestamp: now.toISOString(),
    checkedCount: enabledJobs.length,
    dueCount,
    executedCount,
    skippedCount,
    failedCount,
    results,
  };
}
