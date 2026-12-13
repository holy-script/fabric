/**
 * Fabric OS — Dynamic Cron & Reminder Dispatcher Engine
 *
 * Evaluates due recurring cron jobs, interval schedules, and one-shot reminders;
 * injects live Fabric context for AI prompts; checks conditional suppression rules;
 * executes webhook / HTN / briefing / sentinel / reminder payloads; delivers interactive
 * Telegram cards (with Done / Snooze / Pause controls) and SMS; records run history;
 * and triggers QStash next-run wakeup sync.
 */

import { Bot, InlineKeyboard } from "grammy";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { config } from "../../config/env.js";
import {
  listCronJobs,
  getCronJob,
  recordCronExecution,
  syncCronWakeup,
  updateCronJob,
  type CronJobRecord,
  type CronStoreOptions,
} from "../../db/crons.js";
import { getActiveSession, getRecentTrades, getUserState } from "../../db/firestore.js";
import { readMemoryRecords } from "../../db/memory.js";
import { generateMorningBriefing } from "../../bot/commands/briefing.js";
import { exportSentinelReconToNotion, isNotionConfigured } from "../../notion/exporter.js";
import { runNightlyConsolidation } from "../../ai/consolidation.js";
import {
  sendDawnBriefing,
  sendMiddayReset,
  sendTwilightSettle,
} from "../heartbeat.js";
import { SMSClient } from "../sms/client.js";
import { defaultCalendarService } from "../calendar.js";
import { getGoldbeesAnalysis } from "../goldbees.js";
import { getFociBridgeState } from "../../integrations/foci/bridge.js";
import { compileGoalToPlan } from "../../tasks/planner.js";
import { savePlanLocal, savePlanFirestore } from "../../tasks/store.js";
import {
  formatLocalDateTime,
  getScheduleSlotKey,
  isTimestampAllowed,
} from "./parser.js";
import type { QStashSyncResult } from "./qstash.js";

export type TelegramSender = (
  userId: string,
  text: string,
  replyMarkup?: InlineKeyboard
) => Promise<void>;
export type SmsSender = (to: string, text: string) => Promise<void>;
export type PromptGenerator = (prompt: string, job: CronJobRecord) => Promise<string>;
export type ConditionEvaluator = (
  condition: string,
  job: CronJobRecord
) => Promise<{ pass: boolean; reason?: string }>;

export interface CronDispatchOptions {
  now?: Date;
  dryRun?: boolean;
  graceWindowMinutes?: number;
  storeOptions?: CronStoreOptions;
  bot?: Bot | { api: Bot["api"] };
  telegramSender?: TelegramSender;
  smsSender?: SmsSender;
  promptGenerator?: PromptGenerator;
  conditionEvaluator?: ConditionEvaluator;
  fetcher?: typeof fetch;
  manualTrigger?: boolean;
  respectConditionOnManual?: boolean;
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
  suppressedReason?: string;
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
  wakeup?: QStashSyncResult;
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

async function withFastTimeout<T>(promise: Promise<T>, ms: number = 1500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Builds interactive Telegram inline buttons (Done / Snooze +15m / +1h / Pause)
 * while respecting Telegram's strict 64-byte `callback_data` limit.
 */
export function buildReminderActionKeyboard(job: CronJobRecord): InlineKeyboard | undefined {
  const kb = new InlineKeyboard();
  const candidates: Array<{ label: string; data: string; row?: boolean }> = [
    { label: "✅ Done", data: `cron:done:${job.key}` },
    { label: "⏰ +15m", data: `cron:snz:15m:${job.key}` },
    { label: "⏰ +1h", data: `cron:snz:1h:${job.key}`, row: true },
    { label: job.enabled ? "⏸️ Pause" : "▶️ Resume", data: `cron:t:${job.key}` },
  ];

  let added = 0;
  for (const item of candidates) {
    if (Buffer.byteLength(item.data, "utf8") <= 64) {
      kb.text(item.label, item.data);
      added++;
      if (item.row) kb.row();
    }
  }

  return added > 0 ? kb : undefined;
}

/**
 * Sends a message to Telegram with Markdown-to-plain-text fallback so formatting issues never drop alerts.
 */
export async function safeSendTelegram(
  bot: Bot | { api: Bot["api"] },
  userId: string,
  text: string,
  replyMarkup?: InlineKeyboard
): Promise<void> {
  try {
    await bot.api.sendMessage(userId, text, {
      parse_mode: "Markdown",
      reply_markup: replyMarkup,
      link_preview_options: { is_disabled: true },
    });
  } catch (err: any) {
    console.warn(`[CronScheduler] Markdown send failed for ${userId}, falling back to plain text:`, err?.message);
    const plain = text.replace(/[*_`\[\]()]/g, "");
    await bot.api.sendMessage(userId, plain, {
      reply_markup: replyMarkup,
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

/**
 * Gathers live Fabric OS context snippets requested via `job.contextSources`.
 */
export async function collectContextForPrompt(job: CronJobRecord): Promise<string> {
  const sources = job.contextSources || [];
  if (sources.length === 0) return "";

  const blocks: string[] = [];

  for (const rawSource of sources) {
    const src = rawSource.toLowerCase().trim();
    try {
      if (src === "memory" || src.startsWith("memory:")) {
        const domain = src.includes(":") ? src.split(":")[1] : undefined;
        const records = await withFastTimeout(
          readMemoryRecords({ domain, limit: 5 }),
          1500
        );
        if (records.length > 0) {
          const summary = records
            .map((r) => `- [${r.domain}] ${r.title}: ${r.content.slice(0, 160)}`)
            .join("\n");
          blocks.push(`Working Memory (${domain || "all"}):\n${summary}`);
        }
      } else if (src === "telemetry") {
        const [state, active, trades] = await withFastTimeout(
          Promise.all([
            getUserState(job.userId),
            getActiveSession(job.userId),
            getRecentTrades(job.userId, 5),
          ]),
          1500
        );
        const recentText = trades
          .map((t) => `${t.moduleName} (${t.focusActualHours}h, E:${t.energyDelta})`)
          .join("; ");
        blocks.push(
          `4F Telemetry:\n- Total Focus: ${state.totalFocusHours}h | Avg Energy: ${state.averageEnergyDelta}\n- Active /spark: ${
            active ? active.taskDescription : "None"
          }\n- Recent Trades: ${recentText || "None"}`
        );
      } else if (src === "calendar") {
        const events = defaultCalendarService.listEvents({ limit: 6 });
        if (events.length > 0) {
          const evText = events
            .map((e) => `- ${e.title} (${e.category}, ${e.startTime} → ${e.endTime})`)
            .join("\n");
          blocks.push(`Calendar Blocks:\n${evText}`);
        }
      } else if (src === "goldbees") {
        const gold = await withFastTimeout(getGoldbeesAnalysis(), 2000);
        blocks.push(
          `GOLDBEES ETF:\n- Price: ₹${gold.currentPrice} | Drawdown: ${gold.drawdownPercent}% | RSI14: ${gold.rsi14} | Zone: ${gold.recommendation.zone}`
        );
      } else if (src === "foci") {
        const foci = getFociBridgeState(job.userId);
        blocks.push(`FOCI Bio-State:\n${JSON.stringify(foci).slice(0, 320)}`);
      }
    } catch {
      // Non-blocking context skip if external store is unreachable
    }
  }

  return blocks.join("\n\n");
}

/**
 * Evaluates optional conditional firing guards (`if_no_active_spark`, `if_no_trade_within_hours:3`, `if_goldbees_dip`, etc.).
 */
export async function evaluateCronCondition(
  job: CronJobRecord,
  options: CronDispatchOptions = {}
): Promise<{ pass: boolean; reason?: string }> {
  const cond = (job.condition || "").trim();
  if (!cond) return { pass: true };

  if (options.conditionEvaluator) {
    return options.conditionEvaluator(cond, job);
  }

  const lower = cond.toLowerCase();

  try {
    if (lower === "if_no_active_spark") {
      const active = await withFastTimeout(getActiveSession(job.userId), 1500);
      if (active) {
        return {
          pass: false,
          reason: `Suppressed: active /spark session '${active.taskDescription}' is running.`,
        };
      }
      return { pass: true };
    }

    if (lower === "if_active_spark") {
      const active = await withFastTimeout(getActiveSession(job.userId), 1500);
      if (!active) {
        return { pass: false, reason: "Suppressed: no active /spark session running." };
      }
      return { pass: true };
    }

    if (lower.startsWith("if_no_trade_within_hours")) {
      const hoursStr = lower.split(":")[1];
      const thresholdHours = hoursStr ? Math.max(parseFloat(hoursStr) || 3, 0.1) : 3;
      const trades = await withFastTimeout(getRecentTrades(job.userId, 5), 1500);
      const nowMs = (options.now || new Date()).getTime();
      const recent = trades.find(
        (t) => nowMs - new Date(t.timestamp).getTime() <= thresholdHours * 3_600_000
      );
      if (recent) {
        return {
          pass: false,
          reason: `Suppressed: trade '${recent.moduleName}' logged within ${thresholdHours}h.`,
        };
      }
      return { pass: true };
    }

    if (lower === "if_goldbees_dip") {
      const gold = await withFastTimeout(getGoldbeesAnalysis(), 2500);
      const isDip =
        gold.drawdownPercent <= -3.0 ||
        gold.rsi14 < 45 ||
        gold.recommendation.zone !== "HOLD_OBSERVE";
      if (!isDip) {
        return {
          pass: false,
          reason: `Suppressed: GOLDBEES drawdown (${gold.drawdownPercent}%) & RSI (${gold.rsi14}) not in dip zone.`,
        };
      }
      return { pass: true };
    }

    if (lower === "if_negative_energy") {
      const state = await withFastTimeout(getUserState(job.userId), 1500);
      if ((state.averageEnergyDelta || 0) >= 0) {
        return {
          pass: false,
          reason: `Suppressed: energy delta (${state.averageEnergyDelta}) is non-negative.`,
        };
      }
      return { pass: true };
    }
  } catch (err: any) {
    // Fail open only if condition evaluator fails unexpectedly? Wait: log and skip safely? No, pass if telemetry unavailable? Actually skipping avoids false alarms or passing informs — let's fail open with warning or fail closed? Let's log and allow so connectivity glitches don't silently kill reminders, unless explicit test fails.
    console.warn(`[CronScheduler] Condition check '${cond}' warning:`, err?.message);
  }

  return { pass: true };
}

async function defaultPromptGenerator(promptText: string, job: CronJobRecord): Promise<string> {
  const genAI = new GoogleGenerativeAI(config.geminiApiKey);
  const model = genAI.getGenerativeModel({
    model: process.env.FABRIC_GEMINI_MODEL || "gemini-2.5-flash",
  });
  const liveContext = await collectContextForPrompt(job);
  const sys = `You are Fabric OS's autonomous scheduled agent executing cron job "${job.title}" (${job.timezone}). Keep the output crisp, high-signal, and formatted cleanly in Telegram Markdown.`;
  const parts: Array<{ text: string }> = [{ text: sys }];
  if (liveContext) {
    parts.push({ text: `Live Fabric OS Context:\n${liveContext}` });
  }
  parts.push({ text: promptText });
  const res = await model.generateContent(parts);
  return res.response.text().trim();
}

function stripMarkdownForSms(text: string): string {
  return text.replace(/[*_`~]/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

function formatReminderMessage(job: CronJobRecord, now: Date): string {
  const scheduleSummary =
    job.scheduleType === "once"
      ? "One-shot Reminder"
      : job.scheduleType === "interval"
      ? `Interval: \`${job.interval || `every ${job.intervalMinutes}m`}\``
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
  const startedAt = Date.now();
  const now = options.now || new Date();
  const bot = options.bot || getDefaultBot();
  const fetcher = options.fetcher || globalThis.fetch;
  const telegramSender: TelegramSender =
    options.telegramSender ||
    (async (uid, text, replyMarkup) => safeSendTelegram(bot, uid, text, replyMarkup));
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

  // Conditional guard (checked on scheduled runs, or manual if respectConditionOnManual is true)
  const shouldCheckCondition =
    Boolean(job.condition) && (!options.manualTrigger || options.respectConditionOnManual);
  if (shouldCheckCondition) {
    const condResult = await evaluateCronCondition(job, options);
    if (!condResult.pass) {
      const reason = condResult.reason || `Condition '${job.condition}' not met`;
      if (!options.dryRun) {
        await recordCronExecution(
          job.id,
          {
            status: "skipped",
            slotKey: options.manualTrigger ? job.lastRunSlot : slotKey,
            suppressedReason: reason,
            error: null,
            now,
            durationMs: Date.now() - startedAt,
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
        status: "skipped",
        deliveredChannels: [],
        suppressedReason: reason,
        outputPreview: reason,
        dryRun: Boolean(options.dryRun),
      };
    }
  }

  const deliveredChannels: string[] = [];

  try {
    let telegramText = "";
    let smsText = "";
    let replyMarkup: InlineKeyboard | undefined;
    let alreadySentViaHeartbeatHelper = false;

    switch (job.jobType) {
      case "reminder": {
        telegramText = formatReminderMessage(job, now);
        smsText = `[Fabric Reminder] ${job.title}: ${job.message}`;
        replyMarkup = buildReminderActionKeyboard(job);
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
        replyMarkup = buildReminderActionKeyboard(job);
        break;
      }

      case "webhook": {
        if (!job.webhookUrl) {
          throw new Error(`Webhook job '${job.key}' is missing 'webhookUrl'.`);
        }
        const method = job.webhookMethod || "POST";
        const payloadBody = JSON.stringify({
          source: "fabric_os_cron",
          jobId: job.id,
          key: job.key,
          title: job.title,
          message: job.message,
          userId: job.userId,
          triggeredAt: now.toISOString(),
        });

        let statusText = `Dry run (${method} ${job.webhookUrl})`;
        if (!options.dryRun) {
          const resp = await fetcher(job.webhookUrl, {
            method,
            headers: {
              "Content-Type": "application/json",
              ...(job.webhookHeaders || {}),
            },
            ...(method !== "GET" ? { body: payloadBody } : {}),
          });
          if (!resp.ok) {
            const errTxt = await resp.text().catch(() => resp.statusText);
            throw new Error(`Webhook ${method} ${job.webhookUrl} failed (${resp.status}): ${errTxt}`);
          }
          deliveredChannels.push("webhook");
          statusText = `HTTP ${resp.status} (${method} ${job.webhookUrl})`;
        }

        telegramText = `🔗 *Webhook Dispatched:* *${job.title}*\n• *Result:* \`${statusText}\`\n• *Message:* ${job.message}`;
        smsText = `[Fabric Webhook] ${job.title}: ${statusText}`;
        break;
      }

      case "htn_task": {
        const plan = await compileGoalToPlan(job.message);
        if (!options.dryRun) {
          await savePlanLocal(plan).catch(() => {});
          await withFastTimeout(savePlanFirestore(plan), 1500).catch(() => {});
        }
        const stepsPreview = plan.steps
          .slice(0, 4)
          .map((s, idx) => `${idx + 1}. \`${s.actionType}\` — ${s.title}`)
          .join("\n");
        telegramText =
          `⚡ *Scheduled HTN Plan Compiled:* *${plan.goal}*\n` +
          `🆔 \`${plan.id}\` • ${plan.steps.length} step(s)\n\n` +
          `${stepsPreview}`;
        smsText = `[Fabric HTN] Compiled '${plan.goal}' (${plan.steps.length} steps)`;
        break;
      }

      default:
        throw new Error(`Unsupported jobType '${job.jobType}'`);
    }

    if (!options.dryRun) {
      if ((job.channel === "telegram" || job.channel === "both") && !alreadySentViaHeartbeatHelper) {
        await telegramSender(job.userId, telegramText, replyMarkup);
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
          durationMs: Date.now() - startedAt,
          deliveredChannels,
          preview: telegramText.slice(0, 180),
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
          durationMs: Date.now() - startedAt,
          deliveredChannels,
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
 * Uses `lastRunSlot` deduplication so repeated ticks within the same slot never double-send,
 * respects `expiresAt` and `activeWindow`/`quietHours`, and syncs the next QStash wakeup once.
 */
export async function dispatchDueCronJobs(
  options: CronDispatchOptions = {}
): Promise<CronDispatchSummary> {
  const now = options.now || new Date();
  const nowMs = now.getTime();
  const recurringGraceMs = (options.graceWindowMinutes ?? 120) * 60_000;
  const onceGraceMs = Math.max(recurringGraceMs, 24 * 60 * 60_000);
  const perJobStoreOptions: CronStoreOptions = {
    ...options.storeOptions,
    skipWakeupSync: true,
  };

  const enabledJobs = await listCronJobs({ enabled: true, limit: 200 }, perJobStoreOptions);
  const results: CronExecutionResult[] = [];
  let dueCount = 0;
  let executedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const job of enabledJobs) {
    if (!job.nextRunAt) continue;

    // Check auto-expiry before evaluating run
    if (job.expiresAt && nowMs > new Date(job.expiresAt).getTime()) {
      if (!options.dryRun) {
        await updateCronJob(job.id, { enabled: false }, perJobStoreOptions).catch(() => {});
      }
      skippedCount++;
      results.push({
        jobId: job.id,
        key: job.key,
        title: job.title,
        jobType: job.jobType,
        status: "skipped",
        deliveredChannels: [],
        suppressedReason: "Job expired past expiresAt",
        outputPreview: "Expired past expiresAt",
      });
      continue;
    }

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

    // Active window / quiet hours guard at actual execution moment
    if (
      (job.activeWindow || job.quietHours) &&
      !isTimestampAllowed(now, job.timezone, job.activeWindow ?? undefined, job.quietHours ?? undefined)
    ) {
      skippedCount++;
      const reason = "Outside activeWindow / inside quietHours at execution time";
      if (!options.dryRun) {
        await recordCronExecution(
          job.id,
          {
            status: "skipped",
            slotKey,
            suppressedReason: reason,
            error: null,
            now,
            advanceSchedule: true,
          },
          perJobStoreOptions
        );
      }
      results.push({
        jobId: job.id,
        key: job.key,
        title: job.title,
        jobType: job.jobType,
        status: "skipped",
        deliveredChannels: [],
        suppressedReason: reason,
        outputPreview: reason,
      });
      continue;
    }

    // Stale overdue guard (fast-forward old missed recurring slots instead of blasting stale runs)
    const maxGrace = job.scheduleType === "once" ? onceGraceMs : recurringGraceMs;
    if (nowMs - nextRunMs > maxGrace && job.scheduleType !== "once") {
      skippedCount++;
      if (!options.dryRun) {
        await recordCronExecution(
          job.id,
          {
            status: "skipped",
            slotKey,
            suppressedReason: `Stale window (${Math.round((nowMs - nextRunMs) / 60000)}m overdue)`,
            error: `Skipped stale window (${Math.round((nowMs - nextRunMs) / 60000)}m overdue); advanced to next run`,
            now,
            advanceSchedule: true,
          },
          perJobStoreOptions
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

    const res = await executeCronJob(job, {
      ...options,
      now,
      storeOptions: perJobStoreOptions,
    });
    results.push(res);
    if (res.status === "ok") executedCount++;
    else if (res.status === "skipped") skippedCount++;
    else failedCount++;
  }

  let wakeup: QStashSyncResult | undefined;
  if (!options.dryRun && !options.storeOptions?.skipWakeupSync) {
    wakeup = await syncCronWakeup(options.storeOptions).catch((err) => ({
      action: "error" as const,
      error: err?.message || String(err),
    }));
  }

  return {
    timestamp: now.toISOString(),
    checkedCount: enabledJobs.length,
    dueCount,
    executedCount,
    skippedCount,
    failedCount,
    ...(wakeup ? { wakeup } : {}),
    results,
  };
}
