/**
 * Fabric OS — Dynamic Cron & Reminder Dispatcher Engine
 *
 * Evaluates due recurring cron jobs, interval schedules, and one-shot reminders;
 * injects live Fabric context for AI prompts; checks conditional suppression rules;
 * executes webhook / HTN / briefing / sentinel / reminder payloads; delivers interactive
 * Telegram cards (with Done / Snooze / Pause controls) and SMS; records run history;
 * and triggers QStash next-run wakeup sync.
 */

import { Bot, InlineKeyboard, InputFile } from "grammy";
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
import { readMemoryRecords, type MemoryStoreOptions } from "../../db/memory.js";
import { searchGraph } from "../../graph/query.js";
import { listSongs } from "../../music/store.js";
import { generateMorningBriefing } from "../../bot/commands/briefing.js";
import { exportSentinelReconToNotion, isNotionConfigured } from "../../notion/exporter.js";
import { runNightlyConsolidation } from "../../ai/consolidation.js";
import {
  sendDawnBriefing,
  sendMiddayReset,
  sendTwilightSettle,
} from "../heartbeat.js";
import { SMSClient } from "../sms/client.js";
import { getGoldbeesAnalysis } from "../goldbees.js";
import {
  readCalendarSensor,
  readFociSensor,
  readWearablesSensor,
  type SensorReading,
} from "../sensors.js";
import { compileGoalToPlan } from "../../tasks/planner.js";
import { savePlanLocal, savePlanFirestore } from "../../tasks/store.js";
import {
  fetchNewSavedReels,
  getStoredInstagramSession,
  isReelAlreadyIngested,
  type InstagramSessionData,
  type SavedReelItem,
} from "../../integrations/instagram/saved-poller.js";
import {
  ingestSavedReel,
  type IngestedReelResult,
} from "../../integrations/instagram/vault-ingester.js";
import {
  formatLocalDateTime,
  getScheduleSlotKey,
  isTimestampAllowed,
} from "./parser.js";
import type { QStashSyncResult } from "./qstash.js";
import {
  generateSpokenBriefingAudio,
  synthesizeIntelligentSpokenScript,
  type SpokenBriefingAudioResult,
} from "../tts.js";

export type TelegramSender = (
  userId: string,
  text: string,
  replyMarkup?: InlineKeyboard,
  parseMode?: "Markdown" | "HTML"
) => Promise<void>;
export type VoiceBriefingSender = (
  userId: string,
  audio: SpokenBriefingAudioResult,
  caption?: string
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
  voiceBriefingSender?: VoiceBriefingSender;
  voiceSynthesizer?: (text: string) => Promise<SpokenBriefingAudioResult>;
  smsSender?: SmsSender;
  promptGenerator?: PromptGenerator;
  conditionEvaluator?: ConditionEvaluator;
  fetcher?: typeof fetch;
  manualTrigger?: boolean;
  respectConditionOnManual?: boolean;
  /** Skip updating nextRunAt/enabled when manually test-firing */
  preserveScheduleOnManual?: boolean;
  /** Optional injected userState/recentTrades for deterministic condition testing */
  userState?: any;
  recentTrades?: any[];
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
 * Builds interactive Telegram inline buttons for co-pilot prompt cards (Bot API 9.4 `style` hints,
 * 2-per-row wide layout) and standard reminders while respecting Telegram's 64-byte `callback_data` limit.
 */
export function buildReminderActionKeyboard(job: CronJobRecord): InlineKeyboard | undefined {
  const kb = new InlineKeyboard();
  const candidates: Array<{
    label: string;
    data: string;
    style?: "primary" | "success" | "danger";
    row?: boolean;
  }> =
    job.jobType === "prompt"
      ? [
          { label: "✅ Done", data: `cp:done:${job.key}`, style: "success" },
          { label: "🌊 Coast", data: `cp:coast:${job.key}`, row: true },
          { label: "🔀 Swap", data: `cp:swap:${job.key}`, style: "primary" },
          { label: "🎲 Wild", data: `cp:wild:${job.key}`, row: true },
          { label: "🤫 Busy 2h", data: `cp:busy:2h:${job.key}`, style: "danger" },
        ]
      : [
          { label: "✅ Done", data: `cron:done:${job.key}` },
          { label: "⏰ +15m", data: `cron:snz:15m:${job.key}` },
          { label: "⏰ +1h", data: `cron:snz:1h:${job.key}`, row: true },
          { label: job.enabled ? "⏸️ Pause" : "▶️ Resume", data: `cron:t:${job.key}` },
        ];

  let added = 0;
  for (const item of candidates) {
    if (Buffer.byteLength(item.data, "utf8") <= 64) {
      kb.text(
        item.style ? { text: item.label, style: item.style } : item.label,
        item.data
      );
      added++;
      if (item.row) kb.row();
    }
  }

  return added > 0 ? kb : undefined;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtmlAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, "&quot;");
}

function stripHtmlTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function formatInlineMarkdownToHtml(line: string): string {
  let working = line.replace(/\[([^\]]+)\]\(file:\/\/[^)]+\)/g, "`$1`");
  const tokens: string[] = [];
  const stash = (snippet: string): string => {
    const idx = tokens.length;
    tokens.push(snippet);
    return `\x00TOK${idx}\x00`;
  };

  working = working.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label, url) =>
    stash(`<a href="${escapeHtmlAttr(url)}">${escapeHtml(label)}</a>`)
  );
  working = working.replace(/`([^`\n]+)`/g, (_m, code) =>
    stash(`<code>${escapeHtml(code)}</code>`)
  );

  let escaped = escapeHtml(working);
  escaped = escaped.replace(/\*\*([^\*\n]+?)\*\*/g, "<b>$1</b>");
  escaped = escaped.replace(/__([^_\n]+?)__/g, "<b>$1</b>");
  escaped = escaped.replace(/(?<!\w)\*(?=\S)([^\*\n]+?)(?<=\S)\*(?!\w)/g, "<i>$1</i>");
  escaped = escaped.replace(/(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, "<i>$1</i>");

  for (let i = 0; i < tokens.length; i++) {
    escaped = escaped.replace(`\x00TOK${i}\x00`, tokens[i]);
  }
  return escaped;
}

/**
 * Converts standard LLM Markdown into clean, XSS/entity-safe Telegram HTML.
 */
export function markdownToTelegramHtml(md: string): string {
  if (!md) return "";
  const rawLines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let quoteBuffer: string[] = [];

  const flushQuotes = () => {
    if (quoteBuffer.length > 0) {
      const nonEmpty = quoteBuffer.filter((l) => l.trim().length > 0);
      if (nonEmpty.length > 0 && nonEmpty.length <= 2) {
        blocks.push(`<blockquote>${nonEmpty.join("\n")}</blockquote>`);
      } else if (nonEmpty.length > 2) {
        // Reserve <blockquote> for short 1-2 line quotes; render longer sections cleanly
        blocks.push(`<blockquote>${nonEmpty.slice(0, 2).join("\n")}</blockquote>`);
        blocks.push(...nonEmpty.slice(2));
      }
      quoteBuffer = [];
    }
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trimEnd();
    if (/^\s*---+\s*$/.test(line)) {
      flushQuotes();
      continue;
    }

    const quoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (quoteMatch) {
      quoteBuffer.push(formatInlineMarkdownToHtml(quoteMatch[1]));
      continue;
    }
    flushQuotes();

    const headingMatch = line.match(/^\s*#{1,6}\s+(.+)$/);
    if (headingMatch) {
      const inner = formatInlineMarkdownToHtml(headingMatch[1].trim()).replace(/<\/?b>/g, "");
      if (blocks.length > 0 && blocks[blocks.length - 1] !== "") {
        blocks.push("");
      }
      blocks.push(`<b>${inner}</b>`);
      continue;
    }

    const bulleted = line.replace(/^\s*[-*]\s+/, "▸ ").trimEnd();
    blocks.push(formatInlineMarkdownToHtml(bulleted));
  }
  flushQuotes();

  return blocks
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatCompactTimePill(now: Date, timezone: string): string {
  const tz = timezone || "Asia/Kolkata";
  try {
    const hm = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(now);
    const shortPart =
      tz === "Asia/Kolkata"
        ? "IST"
        : new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
            .formatToParts(now)
            .find((p) => p.type === "timeZoneName")?.value || tz;
    return `${hm} ${shortPart}`;
  } catch {
    return now.toISOString().slice(11, 16) + " UTC";
  }
}

/**
 * Formats an AI-generated co-pilot prompt dispatch into a scannable, airy Telegram HTML card.
 */
export function formatCopilotPromptHtml(
  job: CronJobRecord,
  generated: string,
  now: Date = new Date()
): string {
  const timePill = formatCompactTimePill(now, job.timezone);
  const header = `🤖 <b>${escapeHtml(job.title)}</b> · <code>${escapeHtml(timePill)}</code>`;
  const body = markdownToTelegramHtml(generated);
  return body ? `${header}\n\n${body}` : header;
}

function hasKeyboardButtonStyles(replyMarkup?: InlineKeyboard): boolean {
  if (!replyMarkup || !Array.isArray(replyMarkup.inline_keyboard)) return false;
  return replyMarkup.inline_keyboard.some((row) =>
    row.some((btn) => "style" in btn && Boolean((btn as { style?: unknown }).style))
  );
}

function stripKeyboardButtonStyles(replyMarkup?: InlineKeyboard): InlineKeyboard | undefined {
  if (!replyMarkup || !Array.isArray(replyMarkup.inline_keyboard)) return replyMarkup;
  const cleanedRows = replyMarkup.inline_keyboard.map((row) =>
    row.map((btn) => {
      if ("style" in btn) {
        const clone = { ...(btn as unknown as Record<string, unknown>) };
        delete clone.style;
        return clone as unknown as typeof btn;
      }
      return btn;
    })
  );
  return new InlineKeyboard(cleanedRows);
}

function isHttp400Error(err: any): boolean {
  if (!err) return false;
  if (err.error_code === 400 || err.status === 400) return true;
  const msg = String(err.description || err.message || "");
  return /\b400\b|bad request/i.test(msg);
}

const TG_BALANCEABLE_TAGS = new Set(["b", "i", "u", "s", "code", "pre", "blockquote", "a"]);

function updateTgOpenTagStack(chunk: string, stack: Array<{ name: string; open: string }>): void {
  const tagRegex = /<\/?([a-z]+)(?:\s+[^>]*)?>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(chunk)) !== null) {
    const raw = match[0];
    const name = match[1].toLowerCase();
    if (!TG_BALANCEABLE_TAGS.has(name)) continue;
    if (raw.startsWith("</")) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === name) {
          stack.splice(i, 1);
          break;
        }
      }
    } else if (!raw.endsWith("/>")) {
      stack.push({ name, open: raw });
    }
  }
}

function splitSingleTgPart(part: string, limit: number): string[] {
  if (part.length <= limit) return [part];
  const out: string[] = [];
  let remaining = part;
  while (remaining.length > limit) {
    const win = remaining.slice(0, limit);
    let cut = win.lastIndexOf("\n\n");
    if (cut < Math.floor(limit * 0.4)) cut = win.lastIndexOf("\n");
    if (cut < Math.floor(limit * 0.4)) cut = win.lastIndexOf(" ");
    if (cut <= 0) cut = limit;
    out.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining.length > 0) out.push(remaining);
  return out;
}

/**
 * Splits long Telegram HTML into <= maxChars chunks without dropping text,
 * breaking mid-word, or leaving unclosed Telegram HTML tags across chunks.
 */
export function splitTelegramHtmlChunks(html: string, maxChars = 3800): string[] {
  const source = String(html ?? "").trim();
  if (!source) return [];
  if (source.length <= maxChars) return [source];

  const bodyLimit = Math.max(120, Math.max(200, maxChars) - 120);
  const paragraphs = source.split(/\n{2,}/);
  const rawChunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= bodyLimit) {
      current = candidate;
      continue;
    }
    if (current) {
      rawChunks.push(current);
      current = "";
    }
    if (para.length <= bodyLimit) {
      current = para;
      continue;
    }
    for (const line of para.split("\n")) {
      const lineCandidate = current ? `${current}\n${line}` : line;
      if (lineCandidate.length <= bodyLimit) {
        current = lineCandidate;
        continue;
      }
      if (current) {
        rawChunks.push(current);
        current = "";
      }
      if (line.length <= bodyLimit) {
        current = line;
      } else {
        const subParts = splitSingleTgPart(line, bodyLimit);
        for (let i = 0; i < subParts.length - 1; i++) rawChunks.push(subParts[i]);
        current = subParts[subParts.length - 1] ?? "";
      }
    }
  }
  if (current) rawChunks.push(current);

  const balanced: string[] = [];
  const openStack: Array<{ name: string; open: string }> = [];
  for (const raw of rawChunks) {
    const prefix = openStack.map((t) => t.open).join("");
    updateTgOpenTagStack(raw, openStack);
    const suffix = [...openStack].reverse().map((t) => `</${t.name}>`).join("");
    const chunk = `${prefix}${raw}${suffix}`.trim();
    if (chunk) balanced.push(chunk);
  }
  return balanced;
}

/**
 * Sends a message to Telegram with clean Markdown-to-HTML conversion, automatic chunking
 * (<=3800 chars, replyMarkup on final chunk only), Bot API 9.4 `style` 400-fallback,
 * and plain-text fallback.
 */
export async function safeSendTelegram(
  bot: Bot | { api: Bot["api"] },
  userId: string,
  text: string,
  replyMarkup?: InlineKeyboard,
  parseMode: "Markdown" | "HTML" = "Markdown"
): Promise<void> {
  const effectiveParseMode = "HTML" as const;
  const htmlBody = parseMode === "HTML" ? text : markdownToTelegramHtml(text);
  const chunks = splitTelegramHtmlChunks(htmlBody, 3800);
  if (chunks.length === 0) return;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const isLast = i === chunks.length - 1;
    const kb = isLast ? replyMarkup : undefined;
    const plain = stripHtmlTags(chunk);

    try {
      await bot.api.sendMessage(userId, chunk, {
        parse_mode: effectiveParseMode,
        reply_markup: kb,
        link_preview_options: { is_disabled: true },
      });
    } catch (err: any) {
      let activeMarkup = kb;
      if (isHttp400Error(err) && hasKeyboardButtonStyles(kb)) {
        activeMarkup = stripKeyboardButtonStyles(kb);
        console.warn(
          `[CronScheduler] HTTP 400 with styled keyboard for ${userId}; retrying with style stripped.`
        );
        try {
          await bot.api.sendMessage(userId, chunk, {
            parse_mode: effectiveParseMode,
            reply_markup: activeMarkup,
            link_preview_options: { is_disabled: true },
          });
          continue;
        } catch (retryErr: any) {
          console.warn(
            `[CronScheduler] Styled-stripped ${effectiveParseMode} send failed for ${userId}, falling back to plain text:`,
            retryErr?.message
          );
        }
      } else {
        console.warn(
          `[CronScheduler] ${effectiveParseMode} send failed for ${userId}, falling back to plain text:`,
          err?.message
        );
      }

      await bot.api.sendMessage(userId, plain, {
        reply_markup: activeMarkup,
        link_preview_options: { is_disabled: true },
      });
    }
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
      model: config.geminiModel,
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

const TEST_MEMORY_KEY_REGEX =
  /^(mcp_qc_|gemini_casing_test_|crud_del_test_|temp_delete_|iitm_csd_cache_notes_\d+)/i;

export interface CollectContextOptions {
  memoryStoreOptions?: MemoryStoreOptions;
  now?: Date;
  icsUrl?: string;
  fetcher?: typeof fetch;
  fociSensor?: SensorReading<any>;
  wearablesSensor?: SensorReading<any>;
  calendarSensor?: SensorReading<any[]>;
}

/**
 * Gathers live Fabric OS context snippets requested via `job.contextSources`.
 */
export async function collectContextForPrompt(
  job: CronJobRecord,
  options: CollectContextOptions = {}
): Promise<string> {
  const sources = job.contextSources || [];
  if (sources.length === 0) return "";

  const blocks: string[] = [];

  for (const rawSource of sources) {
    const trimmedRaw = rawSource.trim();
    const src = trimmedRaw.toLowerCase();
    try {
      if (src === "memory" || src.startsWith("memory:")) {
        const spec = trimmedRaw.includes(":")
          ? trimmedRaw.slice(trimmedRaw.indexOf(":") + 1).trim()
          : "";

        if (spec.includes("/")) {
          const slashIdx = spec.indexOf("/");
          const domain = spec.slice(0, slashIdx).trim();
          const key = spec.slice(slashIdx + 1).trim();
          const records = await withFastTimeout(
            readMemoryRecords({ domain, key, limit: 1 }, options.memoryStoreOptions),
            1500
          );
          if (records.length > 0) {
            const r = records[0];
            blocks.push(
              `Working Memory (${r.domain}/${r.key} — ${r.title}):\n${r.content.slice(0, 3500)}`
            );
          }
        } else {
          const domain = spec || undefined;
          const records = await withFastTimeout(
            readMemoryRecords({ domain, limit: 25 }, options.memoryStoreOptions),
            1500
          );
          const filtered = records
            .filter((r) => !TEST_MEMORY_KEY_REGEX.test(r.key || ""))
            .slice(0, 5);
          if (filtered.length > 0) {
            const summary = filtered
              .map((r) => `- [${r.domain}/${r.key}] ${r.title}: ${r.content.slice(0, 700)}`)
              .join("\n");
            blocks.push(`Working Memory (${domain || "all"}):\n${summary}`);
          }
        }
      } else if (src.startsWith("knowledge:")) {
        const query = trimmedRaw.slice("knowledge:".length).trim() || "vitality focus";
        const result = await withFastTimeout(searchGraph(query, 3), 1500);
        const topNodes = (result.nodes || []).slice(0, 3);
        if (topNodes.length > 0) {
          const lines = topNodes.map((n) => {
            const props = n.properties || {};
            const detail =
              (props.actionableTakeaway as string) || n.description || "Curated concept";
            const url =
              (props.telegramUrl as string) ||
              (props.streamUrl as string) ||
              (props.notionUrl as string) ||
              (props.sourceUrl as string);
            return `- ${n.label}: ${detail}${url ? ` (${url})` : ""}`;
          });
          blocks.push(`Knowledge Vault (${query}):\n${lines.join("\n")}`);
        }
      } else if (src === "music" || src.startsWith("music:")) {
        const intent = trimmedRaw.includes(":")
          ? trimmedRaw.slice(trimmedRaw.indexOf(":") + 1).trim()
          : "";
        const songs = await withFastTimeout(listSongs(), 1500);
        if (songs.length > 0) {
          const keywords = intent
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length >= 2);
          const scored = songs.map((song) => {
            const haystack = [
              song.title,
              song.artist,
              song.context?.personalNote || "",
              ...(song.context?.sonicTexture?.mood || []),
              ...(song.context?.sonicTexture?.genreTags || []),
            ]
              .join(" ")
              .toLowerCase();
            let score = 0;
            for (const kw of keywords) {
              if (haystack.includes(kw)) score += 2;
            }
            return { song, score };
          });
          scored.sort(
            (a, b) =>
              b.score - a.score ||
              (b.song.telemetry?.updatedAt || 0) - (a.song.telemetry?.updatedAt || 0)
          );
          const top = scored.slice(0, 3).map(({ song }) => {
            const energy = song.context?.sonicTexture?.energyLevel ?? "?";
            const note = song.context?.personalNote
              ? ` — "${song.context.personalNote.slice(0, 120)}"`
              : "";
            return `- ${song.title} (${song.artist}, Energy: ${energy}/10)${note}${song.url ? ` — ${song.url}` : ""}`;
          });
          blocks.push(`Sonic Mind${intent ? ` (${intent})` : ""}:\n${top.join("\n")}`);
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
        const reading =
          options.calendarSensor ||
          (await readCalendarSensor({
            now: options.now,
            icsUrl: options.icsUrl,
            fetcher: options.fetcher,
          }));
        const events = reading.payload || [];
        if (events.length > 0) {
          const evText = events
            .map((e) => `- ${e.title} (${e.category}, ${e.startTime} → ${e.endTime})`)
            .join("\n");
          blocks.push(`Calendar Blocks:\n${evText}`);
        } else {
          blocks.push(`Calendar Blocks: No upcoming blocks in the next 24h.`);
        }
      } else if (src === "goldbees" || src === "market" || src === "market_dip") {
        const gold = await withFastTimeout(getGoldbeesAnalysis(), 2000);
        blocks.push(
          `${config.defaultMarketWatch} ETF:\n- Price: ₹${gold.currentPrice} | Drawdown: ${gold.drawdownPercent}% | RSI14: ${gold.rsi14} | Zone: ${gold.recommendation.zone}`
        );
      } else if (src === "foci") {
        const reading =
          options.fociSensor ||
          (await readFociSensor(job.userId, { now: options.now }));
        if (!reading.available) {
          blocks.push("FOCI: offline/not worn — do not assume live breath telemetry");
        } else {
          const p = reading.payload || {};
          const bpm = p.breath?.respirationRate ?? p.respirationRate ?? "?";
          const depth = p.breath?.diaphragmaticDepth ?? p.diaphragmaticDepth ?? "?";
          blocks.push(
            `FOCI Bio-State (age ${reading.ageMinutes ?? 0}m):\n- State: ${p.mentalState || "active"} | Respiration: ${bpm} bpm | Depth: ${depth}%`
          );
        }
      } else if (src === "wearables") {
        const reading =
          options.wearablesSensor ||
          (await readWearablesSensor(job.userId, { now: options.now }));
        if (!reading.available || !reading.payload) {
          blocks.push("Wearables: offline/stale — do not assume live biometric recovery");
        } else {
          const snap = reading.payload;
          blocks.push(
            `Wearables (age ${reading.ageMinutes ?? 0}m, ${snap.source}):\n- Recovery: ${snap.recovery?.score ?? "?"}/100 | Sleep: ${snap.sleep?.totalHours ?? "?"}h | HRV: ${snap.hrv?.value ?? "?"}ms | RHR: ${snap.heartRate?.resting ?? "?"}bpm`
          );
        }
      }
    } catch {
      // Non-blocking context skip if external store is unreachable
    }
  }

  return blocks.join("\n\n");
}

/**
 * Evaluates optional conditional firing guards (`if_no_active_spark`, `if_no_trade_within_hours:3`,
 * `if_silent_hours:6`, `busyUntil`, `if_goldbees_dip`, etc.).
 */
export async function evaluateCronCondition(
  job: CronJobRecord,
  options: CronDispatchOptions = {}
): Promise<{ pass: boolean; reason?: string }> {
  const cond = (job.condition || "").trim();
  const now = options.now || new Date();
  const nowMs = now.getTime();

  // Check operator busy/silence window for non-urgent prompt/reminder jobs
  const isPromptOrReminder = job.jobType === "prompt" || job.jobType === "reminder";
  let cachedUserState: any = options.userState;
  const loadUserState = async () => {
    if (cachedUserState !== undefined) return cachedUserState;
    if (process.env.FABRIC_SKIP_FIRESTORE === "1") return null;
    cachedUserState = await withFastTimeout(getUserState(job.userId), 1500);
    return cachedUserState;
  };

  if (isPromptOrReminder && !options.conditionEvaluator) {
    try {
      const state = await loadUserState();
      if (state?.busyUntil) {
        const busyMs = new Date(state.busyUntil).getTime();
        if (!isNaN(busyMs) && busyMs > nowMs) {
          return {
            pass: false,
            reason: `Suppressed: operator in busy/silence window until ${new Date(busyMs).toISOString()}.`,
          };
        }
      }
    } catch {
      // Non-blocking if userState unavailable
    }
  }

  if (!cond) return { pass: true };

  if (options.conditionEvaluator) {
    return options.conditionEvaluator(cond, job);
  }

  const lower = cond.toLowerCase();

  try {
    if (lower === "if_silent_hours" || lower.startsWith("if_silent_hours:")) {
      const hoursStr = lower.includes(":") ? lower.split(":")[1] : undefined;
      const thresholdHours = hoursStr ? Math.max(parseFloat(hoursStr) || 6, 0.1) : 6;
      const state = await loadUserState();
      let signalRaw = state?.lastHumanSignalAt;
      if (!signalRaw) {
        const trades =
          options.recentTrades !== undefined
            ? options.recentTrades
            : process.env.FABRIC_SKIP_FIRESTORE === "1"
            ? []
            : await withFastTimeout(getRecentTrades(job.userId, 1), 1500);
        signalRaw = trades[0]?.timestamp;
      }
      if (signalRaw) {
        const signalMs =
          typeof signalRaw?.toDate === "function"
            ? signalRaw.toDate().getTime()
            : new Date(signalRaw).getTime();
        if (!isNaN(signalMs)) {
          const ageHours = (nowMs - signalMs) / 3_600_000;
          if (ageHours < thresholdHours) {
            return {
              pass: false,
              reason: `Suppressed: human signal recorded ${ageHours.toFixed(1)}h ago (< ${thresholdHours}h).`,
            };
          }
        }
      }
      return { pass: true };
    }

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
      const trades =
        options.recentTrades !== undefined
          ? options.recentTrades
          : await withFastTimeout(getRecentTrades(job.userId, 5), 1500);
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

    if (lower === "if_goldbees_dip" || lower === "if_market_dip") {
      const gold = await withFastTimeout(getGoldbeesAnalysis(), 2500);
      const isDip =
        gold.drawdownPercent <= -3.0 ||
        gold.rsi14 < 45 ||
        gold.recommendation.zone !== "HOLD_OBSERVE";
      if (!isDip) {
        return {
          pass: false,
          reason: `Suppressed: ${config.defaultMarketWatch} drawdown (${gold.drawdownPercent}%) & RSI (${gold.rsi14}) not in dip zone.`,
        };
      }
      return { pass: true };
    }

    if (lower === "if_negative_energy") {
      const state = await loadUserState();
      if ((state?.averageEnergyDelta || 0) >= 0) {
        return {
          pass: false,
          reason: `Suppressed: energy delta (${state?.averageEnergyDelta}) is non-negative.`,
        };
      }
      return { pass: true };
    }
  } catch (err: any) {
    console.warn(`[CronScheduler] Condition check '${cond}' warning:`, err?.message);
  }

  return { pass: true };
}

async function defaultPromptGenerator(promptText: string, job: CronJobRecord): Promise<string> {
  const genAI = new GoogleGenerativeAI(config.geminiApiKey);
  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
  });

  let constitutionBlock = "";
  try {
    const records = await withFastTimeout(
      readMemoryRecords({ domain: "core", key: "fabric_constitution", limit: 1 }),
      1500
    );
    if (records[0]?.content) {
      constitutionBlock = `Fabric Behavioral Constitution:\n${records[0].content.slice(0, 2500)}`;
    }
  } catch {
    // Non-blocking constitution lookup
  }

  const liveContext = await collectContextForPrompt(job);
  const sys = `You are Fabric OS's autonomous scheduled agent executing cron job "${job.title}" (${job.timezone}). Keep the output crisp, high-signal, and formatted cleanly in Telegram Markdown.`;
  const parts: Array<{ text: string }> = [{ text: sys }];
  if (constitutionBlock) {
    parts.push({ text: constitutionBlock });
  }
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
export interface InstagramSyncDeps {
  getSession?: () => Promise<InstagramSessionData | null>;
  fetchReels?: (sessionId: string, maxItems?: number) => Promise<SavedReelItem[]>;
  isIngested?: (url: string) => Promise<boolean>;
  ingestReel?: (
    item: SavedReelItem,
    opts: { userId?: string; skipVault?: boolean }
  ) => Promise<IngestedReelResult>;
  pauseJob?: (jobId: string, reason: string) => Promise<void>;
}

export interface InstagramSyncResult {
  status: "ok" | "skipped" | "auth_error" | "error";
  polledCount: number;
  ingestedCount: number;
  ingested: IngestedReelResult[];
  telegramText: string;
  smsText: string;
  reason?: string;
}

export async function executeInstagramSyncJob(
  job: CronJobRecord,
  options: { dryRun?: boolean; deps?: InstagramSyncDeps } = {}
): Promise<InstagramSyncResult> {
  const getSession = options.deps?.getSession ?? getStoredInstagramSession;
  const fetchReels = options.deps?.fetchReels ?? fetchNewSavedReels;
  const isIngested = options.deps?.isIngested ?? ((url: string) => isReelAlreadyIngested(url));
  const ingestReel =
    options.deps?.ingestReel ??
    ((item: SavedReelItem, opts: { userId?: string; skipVault?: boolean }) =>
      ingestSavedReel(item, opts));
  const pauseJob =
    options.deps?.pauseJob ??
    (async (jobId: string) => {
      await updateCronJob(jobId, { enabled: false }, { skipFirestore: false });
    });

  const session = await getSession();
  if (!session?.sessionId) {
    return {
      status: "skipped",
      polledCount: 0,
      ingestedCount: 0,
      ingested: [],
      telegramText: "",
      smsText: "",
      reason: "No Instagram session configured (skipped silently)",
    };
  }

  let reels: SavedReelItem[] = [];
  try {
    reels = await fetchReels(session.sessionId, 10);
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    const isAuthFailure =
      /401|403|auth|expired|checkpoint|login/i.test(msg);

    if (isAuthFailure) {
      if (!options.dryRun) {
        await pauseJob(job.id, msg).catch(() => {});
      }
      return {
        status: "auth_error",
        polledCount: 0,
        ingestedCount: 0,
        ingested: [],
        telegramText:
          `⚠️ *Instagram Session Expired*\n\n` +
          `Auto-sync has been *paused* to avoid spam.\n` +
          `Refresh your cookie in 1 step:\n` +
          `\`/syncig session <new_sessionid>\`\n\n` +
          `_Or share any Reel link directly from Instagram Lite to this bot — zero cookies required!_`,
        smsText: `Fabric: Instagram session expired. Run /syncig session <cookie> to resume.`,
        reason: msg,
      };
    }

    return {
      status: "error",
      polledCount: 0,
      ingestedCount: 0,
      ingested: [],
      telegramText: "",
      smsText: "",
      reason: msg,
    };
  }

  const pending: SavedReelItem[] = [];
  for (const r of reels) {
    if (!(await isIngested(r.url))) {
      pending.push(r);
      if (pending.length >= 5) break; // Safe inside Vercel 60s window
    }
  }

  if (pending.length === 0) {
    return {
      status: "skipped",
      polledCount: reels.length,
      ingestedCount: 0,
      ingested: [],
      telegramText: "",
      smsText: "",
      reason: `Polled ${reels.length} saved reel(s) — all already ingested`,
    };
  }

  if (options.dryRun) {
    return {
      status: "ok",
      polledCount: reels.length,
      ingestedCount: pending.length,
      ingested: [],
      telegramText: `Dry run: would ingest ${pending.length} new Instagram reel(s).`,
      smsText: `Dry run: ${pending.length} new IG reel(s).`,
    };
  }

  const ingested: IngestedReelResult[] = [];
  for (const item of pending) {
    try {
      const res = await ingestReel(item, {
        userId: job.userId,
        skipVault: true,
      });
      ingested.push(res);
    } catch (err) {
      console.warn(`[InstagramSync] Failed ingesting ${item.url}:`, err);
    }
  }

  if (ingested.length === 0) {
    return {
      status: "skipped",
      polledCount: reels.length,
      ingestedCount: 0,
      ingested: [],
      telegramText: "",
      smsText: "",
      reason: `Attempted ${pending.length} reel(s), none succeeded`,
    };
  }

  const lines = ingested.map((r, i) => {
    const cleanTitle = r.title.replace(/[*_`\[\]()]/g, "");
    const cleanTakeaway = (r.takeaway || "").replace(/[*_`\[\]()]/g, "").slice(0, 100);
    return `${i + 1}. *[${r.quadrant.toUpperCase()}]* ${cleanTitle}\n   💡 _${cleanTakeaway}_`;
  });

  const telegramText =
    `📥 *Cloud Instagram Sync* (${ingested.length} new reel${ingested.length === 1 ? "" : "s"})\n\n` +
    lines.join("\n\n") +
    `\n\n_Live searchable via \`fabric_search_knowledge\`._`;

  const smsText = `Fabric IG Sync: ${ingested.length} new reel(s) indexed into Knowledge Vault.`;

  return {
    status: "ok",
    polledCount: reels.length,
    ingestedCount: ingested.length,
    ingested,
    telegramText,
    smsText,
  };
}

const VOICE_BRIEFING_PROMPT_KEY_RE =
  /(dawn_ignition|morning_briefing|evening_pivot|twilight_winddown|daily_briefing|night_shift)/i;

/**
 * Determines whether a cron job should also deliver a spoken Telegram voice note.
 */
export function shouldDeliverVoiceBriefing(job: CronJobRecord): boolean {
  if (job.deliverAsVoice === true) return true;
  if (job.deliverAsVoice === false) return false;
  if (
    job.jobType === "briefing" ||
    job.jobType === "heartbeat_dawn" ||
    job.jobType === "heartbeat_midday" ||
    job.jobType === "heartbeat_twilight"
  ) {
    return true;
  }
  if (job.jobType === "prompt" && VOICE_BRIEFING_PROMPT_KEY_RE.test(job.key || "")) {
    return true;
  }
  return false;
}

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
    (async (uid, text, replyMarkup, parseMode) =>
      safeSendTelegram(bot, uid, text, replyMarkup, parseMode));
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

  // Conditional & busy-window guard (checked on scheduled runs, or manual if respectConditionOnManual is true)
  const shouldCheckCondition =
    (Boolean(job.condition) || job.jobType === "prompt" || job.jobType === "reminder") &&
    (!options.manualTrigger || options.respectConditionOnManual);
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
    let telegramParseMode: "Markdown" | "HTML" = "Markdown";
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
        telegramText = formatCopilotPromptHtml(job, generated, now);
        telegramParseMode = "HTML";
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

      case "instagram_sync": {
        const igRes = await executeInstagramSyncJob(job, {
          dryRun: options.dryRun,
        });
        if (igRes.status === "skipped") {
          const reason = igRes.reason ?? "No new Instagram reels";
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
                preview: reason,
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
        if (igRes.status === "error") {
          throw new Error(igRes.reason || "Instagram sync failed");
        }
        telegramText = igRes.telegramText;
        smsText = igRes.smsText;
        break;
      }

      default:
        throw new Error(`Unsupported jobType '${job.jobType}'`);
    }

    if (!options.dryRun) {
      if ((job.channel === "telegram" || job.channel === "both") && !alreadySentViaHeartbeatHelper) {
        await telegramSender(job.userId, telegramText, replyMarkup, telegramParseMode);
        deliveredChannels.push("telegram");
      }

      // Non-blocking spoken voice briefing attachment for high-value daily briefings
      if (
        (job.channel === "telegram" || job.channel === "both") &&
        shouldDeliverVoiceBriefing(job) &&
        telegramText.trim().length > 0
      ) {
        let voiceEnabled = true;
        try {
          if (options.userState !== undefined) {
            voiceEnabled = options.userState?.voiceBriefings !== false;
          } else if (process.env.FABRIC_SKIP_FIRESTORE !== "1") {
            const state = await withFastTimeout(getUserState(job.userId), 1200);
            voiceEnabled = (state as any)?.voiceBriefings !== false;
          }
        } catch {
          voiceEnabled = true;
        }

        if (voiceEnabled) {
          try {
            const refined = await synthesizeIntelligentSpokenScript(telegramText);
            const synth = options.voiceSynthesizer ?? ((t: string) => generateSpokenBriefingAudio(t));
            const audio = await synth(refined.script);
            const sendVoice: VoiceBriefingSender =
              options.voiceBriefingSender ??
              (async (uid, a, caption) => {
                await bot.api.sendVoice(uid, new InputFile(a.buffer, a.filename), {
                  caption,
                  parse_mode: "Markdown",
                });
              });
            await sendVoice(job.userId, audio, `🎙️ *${job.title}* · \`${audio.provider}\``);
            deliveredChannels.push("voice");
          } catch (vErr: any) {
            console.warn(
              `[CronScheduler] Spoken voice briefing failed for '${job.key}' (text already delivered):`,
              vErr?.message || String(vErr)
            );
          }
        }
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
