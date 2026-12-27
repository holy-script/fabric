/**
 * Fabric OS — Master MCP Tools & Dispatcher
 * Shared tool catalog and execution engine across Stdio and HTTP/SSE transports.
 */

/**
 * The Fabric: Model Context Protocol (MCP) Server
 * Exposes Fabric OS Knowledge Graph (3,840+ items), 4F Telemetry,
 * Wearable Biometrics, and Polymath Council Deliberation to any local/remote AI agent.
 */

import fs from "fs";
import path from "path";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { Bot } from "grammy";
import { config } from "../config/env.js";
import { searchGraph, getCluster, getGraphStats } from "../graph/query.js";
import { getUserState, createTrade } from "../db/firestore.js";
import type { TradeType } from "../db/types.js";
import { getLatestBiometrics } from "../services/wearables.js";
import { getAllDomains } from "../domains/manager.js";
import { conveneCouncil, formatCouncilCard } from "../ai/council.js";
import { searchWeb, type WebSearchResult } from "../services/websearch.js";
import { defaultCalendarService, type CalendarEventCategory } from "../services/calendar.js";
import { defaultCalendarNotionBridge } from "../services/calendar-notion-sync.js";
import { getDeepResearchAdapter, runDeepResearch } from "../browser/tool.js";
import {
  readMemoryRecords,
  writeMemoryRecord,
  deleteMemoryRecord,
  type MemoryDomain,
  type MemoryType,
  type MemoryStoreOptions,
} from "../db/memory.js";
import {
  listCronJobs,
  getCronJob,
  createCronJob,
  updateCronJob,
  snoozeCronJob,
  deleteCronJob,
  type CronJobRecord,
  type CronStoreOptions,
} from "../db/crons.js";
import { formatLocalDateTime, formatTimeWindow } from "../services/crons/parser.js";
import { triggerCronJobNow, type CronDispatchOptions } from "../services/crons/scheduler.js";

const DEFAULT_USER_ID = config.telegramUserId;
const VAULT_TRACKER_FILE = path.resolve(process.cwd(), ".telegram_vault_tracker.json");

// Helper to look up Telegram cloud stream URL
function getVaultTelegramUrl(sourceUrl?: string): string | null {
  if (!sourceUrl || !fs.existsSync(VAULT_TRACKER_FILE)) return null;
  try {
    const tracker = JSON.parse(fs.readFileSync(VAULT_TRACKER_FILE, "utf-8"));
    const entry = tracker.archivedUrls?.[sourceUrl];
    return entry?.telegramUrl || null;
  } catch {
    return null;
  }
}

// Instantiate Telegram Bot for outbound notifications
const bot = new Bot(config.telegramToken);

// Define MCP Tools

export const FABRIC_MCP_TOOLS: Tool[] = [
  {
    name: "fabric_search_knowledge",
    title: "Search Knowledge Base",
    description:
      "Search The Fabric's 3,840+ curated Knowledge Base (reels, architecture patterns, tech tools, philosophy, systems engineering). Returns actionable takeaways, tags, Notion links, and playable Telegram video streaming links.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search keywords or conceptual topic (e.g., 'fastapi', 'distributed systems', 'dsa', 'stoicism', 'biomechanics')",
        },
        limit: {
          type: "number",
          description: "Maximum number of results to return (default: 8, max: 25)",
        },
        category: {
          type: "string",
          description: "Optional category filter: 'tool' | 'concept' | 'quote' | 'framework' | 'heuristic'",
        },
      },
      required: ["query"],
    },
    annotations: {
      title: "Search Knowledge Base",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    _meta: {
      ui: {
        resourceUri: "ui://fabric/knowledge",
      },
    },
  },
  {
    name: "fabric_memory_read",
    title: "Read Memory Records",
    _meta: {
      ui: {
        resourceUri: "ui://fabric/cockpit",
      },
    },
    description:
      "Retrieve active memory records, plans, commitments, facts, and saved research briefs from Fabric OS working memory. Partitioned by domain (ops, vitality, study, business, research, core). Returns current active versions (superseded versions are filtered out).",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description:
            "Domain slice to query: 'ops' | 'vitality' | 'study' | 'business' | 'research' | 'core' (optional, omit to search across all domains)",
        },
        key: {
          type: "string",
          description:
            "Optional programmatic key to look up a specific memory record (e.g. 'new_room_meal_prep', 'indian_protein_soup_recipes')",
        },
        query: {
          type: "string",
          description: "Keywords or topic to search across title, key, and content",
        },
        type: {
          type: "string",
          description:
            "Type filter: 'fact' | 'plan' | 'research' | 'commitment' (optional)",
        },
        limit: {
          type: "number",
          description: "Maximum number of memory items to return (default: 10, max: 50)",
        },
      },
    },
    annotations: {
      title: "Read Memory Records",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "fabric_memory_write",
    title: "Write Memory Record",
    description:
      "Save, update, or delete an atomic memory record in Fabric OS working memory. Supports full CRUD controls: Create (new key), Update (upserts existing key, automatically superseding previous version to prevent memory duplicates), and Delete (action: 'delete', archives and removes record from active memory). Optionally syncs deep research or finalized plans to Notion Human Vault.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["write", "delete", "archive"],
          description: "CRUD action: 'write' (default, create or update) | 'delete' (archive/remove record from active memory)",
        },
        domain: {
          type: "string",
          description:
            "Target domain slice: 'ops' | 'vitality' | 'study' | 'business' | 'research' | 'core' (default: vitality)",
        },
        key: {
          type: "string",
          description:
            "Programmatic key for this memory within the domain (required for delete; auto-derived from title if omitted during write)",
        },
        title: {
          type: "string",
          description: "Human-readable descriptive title for the memory entry (optional, auto-derived from content)",
        },
        content: {
          type: "string",
          description:
            "The full markdown content, structured plan, key facts, recipe list, or research synthesis (required for write; omit for delete)",
        },
        type: {
          type: "string",
          enum: ["fact", "plan", "research", "commitment"],
          description: "Memory type category: 'fact' | 'plan' | 'research' | 'commitment' (default: plan)",
        },
        sync_to_notion: {
          type: "boolean",
          description:
            "Set to true for comprehensive research briefs or finalized plans to create a dedicated Notion page in the Human Vault (default: false)",
        },
        source_urls: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of citation links, web URLs, or reference materials",
        },
      },
    },
    annotations: {
      title: "Write Memory Record",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "fabric_cron_read",
    title: "Read Cron Jobs & Reminders",
    _meta: {
      ui: {
        resourceUri: "ui://fabric/cockpit",
      },
    },
    description:
      "List or inspect scheduled Fabric OS cron jobs and on-demand reminders (including morning briefings, weekly sentinel audits, and custom Telegram/SMS reminders). Read-only lookup by id, key, enabled state, job_type, schedule_type, or search query.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Optional job ID or slug key to inspect a single cron job or reminder (e.g. 'morning_briefing')",
        },
        key: {
          type: "string",
          description: "Optional slug key to filter or look up a specific cron job or reminder",
        },
        query: {
          type: "string",
          description: "Keywords to search across title, key, message, or cron expression",
        },
        enabled: {
          type: "boolean",
          description: "Optional filter: true for active schedules only, false for paused or completed jobs",
        },
        job_type: {
          type: "string",
          enum: [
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
          ],
          description: "Optional filter by job type",
        },
        schedule_type: {
          type: "string",
          enum: ["cron", "interval", "once"],
          description: "Optional filter: 'cron', 'interval' (every N mins/hours), or 'once'",
        },
        include_history: {
          type: "boolean",
          description: "Include recent execution history logs (default: true for single job lookup)",
        },
        limit: {
          type: "number",
          description: "Maximum number of jobs to return (default: 20, max: 100)",
        },
      },
    },
    annotations: {
      title: "Read Cron Jobs & Reminders",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "fabric_cron_write",
    title: "Manage Cron Jobs & Reminders",
    description:
      "Create, update, snooze, pause, resume, delete, or trigger Fabric OS scheduled cron jobs and on-demand Telegram/SMS/Webhook reminders. Supports recurring 5-field cron ('30 7 * * *', '@weekdays'), intervals ('every 45m'), active/quiet windows ('09:00-21:30'), context-injected AI prompts, conditional firing, and one-shot reminders ('+30m', 'today 18:30').",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["create", "update", "snooze", "delete", "pause", "resume", "trigger"],
          description:
            "CRUD action: 'create' (default) | 'update' | 'snooze' | 'pause' | 'resume' | 'delete' | 'trigger' (run immediately)",
        },
        id: {
          type: "string",
          description: "Target cron job ID or slug key (required for update, snooze, delete, pause, resume, trigger)",
        },
        key: {
          type: "string",
          description: "Programmatic slug key (e.g. 'morning_briefing', 'hydration_loop')",
        },
        title: {
          type: "string",
          description: "Human-readable title for the cron job or reminder",
        },
        message: {
          type: "string",
          description: "Reminder body text, AI prompt text, or HTN task goal (required when creating reminder/prompt/htn_task)",
        },
        schedule: {
          type: "string",
          description: "Recurring 5-field cron schedule (e.g. '30 7 * * *', '0 9 * * 1-5') or macro ('@daily', '@hourly', '@weekdays', '@weekly')",
        },
        interval: {
          type: "string",
          description: "Interval schedule (e.g. 'every 45m', '90m', 'every 2h') when schedule_type is 'interval'",
        },
        run_at: {
          type: "string",
          description:
            "One-shot reminder timestamp: ISO 8601 ('2026-12-11T18:30:00+05:30'), local clock ('today 18:30', 'tomorrow 9am'), or relative offset ('+30m', 'in 2 hours')",
        },
        duration: {
          type: "string",
          description: "Snooze duration for action='snooze' (default: '+15m'; supports '+30m', '1h', 'today 18:00')",
        },
        schedule_type: {
          type: "string",
          enum: ["cron", "interval", "once"],
          description: "Optional explicit schedule type ('cron', 'interval', or 'once'; auto-inferred from fields)",
        },
        timezone: {
          type: "string",
          description: "IANA timezone (default: 'Asia/Kolkata')",
        },
        active_window: {
          type: "string",
          description: "Allowed local time window, e.g. '09:00-21:30' or '09:00-21:30 mon-fri'",
        },
        quiet_hours: {
          type: "string",
          description: "Quiet hours block where job will not fire, e.g. '22:30-07:30'",
        },
        expires_at: {
          type: "string",
          description: "Optional auto-expiry date/offset (e.g. '+7d' or ISO timestamp)",
        },
        job_type: {
          type: "string",
          enum: [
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
          ],
          description: "Job payload type (default: 'reminder')",
        },
        channel: {
          type: "string",
          enum: ["telegram", "sms", "both", "webhook"],
          description: "Notification delivery channel (default: 'telegram', or 'webhook' for webhook jobs)",
        },
        context_sources: {
          type: "array",
          items: { type: "string" },
          description: "Live Fabric context sources to inject for prompt jobs: 'telemetry', 'memory:vitality', 'memory:study', 'calendar', 'market', 'goldbees', 'foci'",
        },
        condition: {
          type: "string",
          description: "Optional suppression guard: 'if_no_active_spark', 'if_active_spark', 'if_no_trade_within_hours:3', 'if_market_dip', 'if_goldbees_dip', 'if_negative_energy'",
        },
        webhook_url: {
          type: "string",
          description: "Target URL when job_type is 'webhook'",
        },
        webhook_method: {
          type: "string",
          enum: ["POST", "GET", "PUT"],
          description: "HTTP method for webhook jobs (default: 'POST')",
        },
        max_runs: {
          type: "number",
          description: "Optional max executions before auto-disabling",
        },
        enabled: {
          type: "boolean",
          description: "Whether the schedule is active (default: true)",
        },
        upsert: {
          type: "boolean",
          description: "If true on create and key exists, updates existing job instead of returning duplicate error",
        },
        dry_run: {
          type: "boolean",
          description: "If true on trigger, previews execution without delivering messages",
        },
        hard_delete: {
          type: "boolean",
          description: "If true on delete, permanently deletes the record instead of soft-archiving",
        },
      },
    },
    annotations: {
      title: "Manage Cron Jobs & Reminders",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

// Tools currently inactive / undergoing testing
export const INACTIVE_TOOLS_UNDER_TESTING: Tool[] = [
  {
    name: "fabric_get_telemetry",
    description:
      "Retrieve the user's real-time 4F Meta-OS telemetry: Currency Balances (Focus hours, Facts acquired, Funds yield, Energy baseline), Continuous Wearable Biometrics (HRV, Sleep stages, Recovery score, Resting HR), and 10-Dimension Aristotelian Mean Scales.",
    inputSchema: {
      type: "object",
      properties: {
        userId: {
          type: "string",
          description: "Target Fabric Telegram user ID (default: primary owner)",
        },
      },
    },
  },
  {
    name: "fabric_convene_council",
    description:
      "Convene The Fabric's Polymath Council — a 5-member adversarial deliberation engine (The Architect, The Quant, The Stoic, The Biomechanic, and The Sceptic) to debate and synthesize any technical, financial, or strategic dilemma into an actionable verdict.",
    inputSchema: {
      type: "object",
      properties: {
        dilemma: {
          type: "string",
          description: "The strategic decision, dilemma, or question to deliberate",
        },
        userId: {
          type: "string",
          description: "Target user ID for personalized context (default: primary owner)",
        },
      },
      required: ["dilemma"],
    },
  },
  {
    name: "fabric_get_cluster",
    description:
      "Retrieve high-level architectural synthesis and core concepts for an entire topic cluster in the Knowledge Graph (e.g. 'fullstack', 'ai-agents', 'movement', 'finance').",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          description: "Cluster ID, label, or topic to inspect",
        },
      },
      required: ["topic"],
    },
  },
  {
    name: "fabric_list_domains",
    description:
      "List the hot-swappable domains currently mounted in the user's Fabric OS workbench slots (e.g., gold-etf, explainable-dsa, sidequest-vault, vitality-grooming) and standby bench.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "fabric_log_trade",
    description:
      "Log a completed 4F transaction into The Fabric on behalf of the user (e.g., when an agent helped acquire high-signal facts or completed a focused session).",
    inputSchema: {
      type: "object",
      properties: {
        tradeType: {
          type: "string",
          enum: ["builder", "learner", "automation"],
          description: "The primary currency of the trade ('builder' | 'learner' | 'automation')",
        },
        focusHours: {
          type: "number",
          description: "Focus hours spent (e.g. 0.5)",
        },
        factsYield: {
          type: "string",
          description: "Count or description of acquired facts/insights",
        },
        fundsCost: {
          type: "number",
          description: "Financial expenditure or cost",
        },
        fundsYield: {
          type: "number",
          description: "Financial yield or return",
        },
        energyDelta: {
          type: "number",
          description: "Subjective energy impact (-5 to +5)",
        },
        moduleName: {
          type: "string",
          description: "Name of the subsystem or module performing the trade",
        },
        note: {
          type: "string",
          description: "Clear description or takeaway of the trade",
        },
      },
      required: ["tradeType", "note"],
    },
  },
  {
    name: "fabric_notify_user",
    description:
      "Dispatch an instant proactive Telegram notification to the user's primary mobile device via The Fabric bot.",
    inputSchema: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Markdown-formatted message text to send to user",
        },
        priority: {
          type: "string",
          enum: ["normal", "urgent"],
          description: "Notification priority (urgent prepends high-signal alert tags)",
        },
      },
      required: ["message"],
    },
  },
  {
    name: "fabric_web_search",
    description:
      "Execute a zero-cost live web search via The Fabric's DuckDuckGo scraper to cross-reference real-time web context with internal vault materials.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Web search query",
        },
        limit: {
          type: "number",
          description: "Max results to return (default: 5)",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "fabric_calendar_block",
    description:
      "Schedule a focused time block on the operator's calendar (Google Calendar & macOS Calendar) with optional automatic Notion sync. Use for focus sprints, study sessions, trade settlements, and deliberate sparring.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Title of the calendar block (e.g. 'Deep Focus: Distributed Systems')",
        },
        durationMinutes: {
          type: "number",
          description: "Duration in minutes (e.g. 30, 45, 90)",
        },
        startTime: {
          type: "string",
          description: "Optional ISO start time (defaults to immediately)",
        },
        category: {
          type: "string",
          enum: ["focus", "trade", "study", "break", "sparring", "review"],
          description: "Category of the time block",
        },
        description: {
          type: "string",
          description: "Detailed session goals, checklist, or context",
        },
        syncToNotion: {
          type: "boolean",
          description: "Whether to immediately sync this block to Notion (default: false)",
        },
      },
      required: ["title", "durationMinutes"],
    },
  },
  {
    name: "fabric_calendar_track",
    description:
      "Track and record completed work or focus sessions in Fabric OS and publish an activity log entry into the Notion database.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Name of the completed activity or sprint",
        },
        durationMinutes: {
          type: "number",
          description: "Minutes spent on the activity",
        },
        category: {
          type: "string",
          enum: ["focus", "trade", "study", "break", "sparring", "review"],
          description: "Activity category",
        },
        takeaway: {
          type: "string",
          description: "Key takeaway, breakthrough, or lesson learned",
        },
        notes: {
          type: "string",
          description: "Detailed notes or 4F outcome",
        },
        syncToNotion: {
          type: "boolean",
          description: "Whether to sync to Notion immediately (default: true)",
        },
      },
      required: ["title", "durationMinutes"],
    },
  },
  {
    name: "fabric_calendar_list",
    description:
      "List upcoming scheduled time blocks and recent tracked focus sessions in Fabric OS.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Maximum number of events to return (default: 10)",
        },
        category: {
          type: "string",
          enum: ["focus", "trade", "study", "break", "sparring", "review"],
          description: "Filter by category",
        },
      },
    },
  },
  {
    name: "fabric_sync_calendar_notion",
    description:
      "Synchronize all pending calendar blocks and time tracking sessions directly into the operator's Notion database.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "fabric_deep_research",
    description:
      "Execute in-depth autonomous web research via Gemini Deep Research in your local signed-in Google AI Pro browser. Explores dozens of sources, executes iterative query plans, and synthesizes reports with zero API fees.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "The research question, architectural dilemma, or topic to investigate deeply",
        },
        exportToDocs: {
          type: "boolean",
          description: "Whether to export the report to Google Docs (default: false)",
        },
        downloadPdf: {
          type: "boolean",
          description: "Whether to download the report as a formatted PDF (default: false)",
        },
        async: {
          type: "boolean",
          description: "If true, starts research in background and returns taskId immediately (default: false)",
        },
      },
      required: ["query"],
    },
  },
];

function normalizeArgs(args: Record<string, any>): Record<string, any> {
  const norm: Record<string, any> = {};
  for (const [k, v] of Object.entries(args || {})) {
    norm[k] = v;
    norm[k.toLowerCase()] = v;
    norm[k.toLowerCase().replace(/[\s_-]+/g, "")] = v;
  }
  return norm;
}

function parseOptionalBoolean(val: any): boolean | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val === "boolean") return val;
  const s = String(val).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return undefined;
}

function formatCronJobMarkdown(
  job: CronJobRecord,
  index?: number,
  includeHistory: boolean = false
): string {
  const statusBadge = job.enabled ? "🟢 ACTIVE" : "⏸️ PAUSED";
  const prefix = index !== undefined ? `### ${index + 1}. ` : `### `;
  const scheduleLabel =
    job.scheduleType === "once"
      ? `One-shot (\`${formatLocalDateTime(job.runAt || job.nextRunAt, job.timezone)}\`)`
      : job.scheduleType === "interval"
      ? `Interval \`${job.interval || `every ${job.intervalMinutes}m`}\` (${job.timezone})`
      : `Cron \`${job.schedule}\` (${job.timezone})`;

  let text = `${prefix}${job.title} [${statusBadge}]\n`;
  text += `* **Key**: \`${job.key}\` | **ID**: \`${job.id}\`\n`;
  text += `* **Type**: \`${job.jobType}\` | **Channel**: \`${job.channel}\` | **Schedule**: ${scheduleLabel}\n`;
  text += `* **Next Run**: ${job.nextRunAt ? formatLocalDateTime(job.nextRunAt, job.timezone) : "_None (paused or completed)_"}\n`;
  const activeStr = formatTimeWindow(job.activeWindow);
  const quietStr = formatTimeWindow(job.quietHours);
  if (activeStr || quietStr || job.expiresAt) {
    const guards: string[] = [];
    if (activeStr) guards.push(`Active: \`${activeStr}\``);
    if (quietStr) guards.push(`Quiet: \`${quietStr}\``);
    if (job.expiresAt) guards.push(`Expires: ${formatLocalDateTime(job.expiresAt, job.timezone)}`);
    text += `* **Guards**: ${guards.join(" | ")}\n`;
  }
  if (job.condition || (job.contextSources && job.contextSources.length > 0)) {
    const extras: string[] = [];
    if (job.condition) extras.push(`Condition: \`${job.condition}\``);
    if (job.contextSources?.length) extras.push(`Context: \`${job.contextSources.join(", ")}\``);
    text += `* **Intelligence**: ${extras.join(" | ")}\n`;
  }
  if (job.webhookUrl) {
    text += `* **Webhook**: \`${job.webhookMethod || "POST"} ${job.webhookUrl}\`\n`;
  }
  if (job.lastRunAt) {
    text += `* **Last Run**: ${formatLocalDateTime(job.lastRunAt, job.timezone)} (\`${job.lastStatus || "ok"}\`, total runs: \`${job.runCount}\`)\n`;
  } else {
    text += `* **Run Count**: \`${job.runCount}\`\n`;
  }
  if (job.lastError) {
    text += `* **Last Error**: ${job.lastError}\n`;
  }
  text += `* **Message / Prompt**: ${job.message}`;

  if (includeHistory && job.recentRuns && job.recentRuns.length > 0) {
    const histLines = job.recentRuns
      .slice(0, 5)
      .map(
        (r) =>
          `  - \`${r.at}\` • **${r.status}**${r.suppressedReason ? ` (${r.suppressedReason})` : ""}${
            r.error ? ` — _${r.error}_` : ""
          }`
      )
      .join("\n");
    text += `\n* **Recent Runs (${job.recentRuns.length})**:\n${histLines}`;
  }
  return text;
}

export interface ExecuteFabricToolContext {
  cronStoreOptions?: CronStoreOptions;
  cronDispatchOptions?: CronDispatchOptions;
  memoryStoreOptions?: MemoryStoreOptions;
}

export async function executeFabricTool(
  name: string,
  args: Record<string, any> = {},
  context: ExecuteFabricToolContext = {}
): Promise<{
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
}> {
  const activeToolNames = [
    "fabric_search_knowledge",
    "fabric_memory_read",
    "fabric_memory_write",
    "fabric_cron_read",
    "fabric_cron_write",
  ];

  // Guard: Check if tool is active
  if (!activeToolNames.includes(name)) {
    return {
      content: [
        {
          type: "text",
          text: `⚠️ Tool '${name}' is currently inactive / under testing. Currently active tools: ${activeToolNames.map((t) => `'${t}'`).join(", ")}.`,
        },
      ],
      isError: true,
    };
  }

  const norm = normalizeArgs(args);

  try {
    // 0a. Tool: fabric_cron_read
    if (name === "fabric_cron_read") {
      const storeOptions = context.cronStoreOptions;
      const singleId = norm.id || norm.jobid || norm.target || norm.key;
      const hasListFilters =
        norm.query !== undefined ||
        norm.q !== undefined ||
        norm.search !== undefined ||
        norm.enabled !== undefined ||
        norm.jobtype !== undefined ||
        norm.scheduletype !== undefined;

      if (singleId && !hasListFilters) {
        const job = await getCronJob(String(singleId).trim(), storeOptions);
        if (!job) {
          return {
            content: [
              {
                type: "text",
                text: `No cron job or reminder found matching '${singleId}'. Call \`fabric_cron_read\` with no id to list all schedules.`,
              },
            ],
          };
        }
        const includeHistory = parseOptionalBoolean(norm.includehistory) ?? true;
        return {
          content: [
            {
              type: "text",
              text: `# ⏰ Fabric OS Cron Job Details\n\n${formatCronJobMarkdown(job, undefined, includeHistory)}`,
            },
          ],
        };
      }

      const enabledFilter = parseOptionalBoolean(norm.enabled);
      const includeHistory = parseOptionalBoolean(norm.includehistory) ?? false;
      const rawLimit = norm.limit;
      const limit = rawLimit ? Math.min(Math.max(parseInt(String(rawLimit), 10) || 20, 1), 100) : 20;
      const jobs = await listCronJobs(
        {
          key: norm.key ? String(norm.key).trim() : undefined,
          query: (norm.query || norm.q || norm.search)
            ? String(norm.query || norm.q || norm.search).trim()
            : undefined,
          enabled: enabledFilter,
          jobType: norm.jobtype ? String(norm.jobtype).trim() : undefined,
          scheduleType: norm.scheduletype ? String(norm.scheduletype).trim() : undefined,
          limit,
        },
        storeOptions
      );

      if (jobs.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No cron jobs or reminders matched your filter. Use \`fabric_cron_write\` to create a new recurring cron or one-shot reminder.`,
            },
          ],
        };
      }

      const body = jobs.map((j, idx) => formatCronJobMarkdown(j, idx, includeHistory)).join("\n\n---\n\n");
      return {
        content: [
          {
            type: "text",
            text: `# ⏰ Fabric OS Scheduled Crons & Reminders (${jobs.length})\n\n${body}`,
          },
        ],
      };
    }

    // 0b. Tool: fabric_cron_write
    if (name === "fabric_cron_write") {
      const storeOptions = context.cronStoreOptions;
      const action = String(
        norm.action ||
          norm.operation ||
          (norm.delete === true ? "delete" : "") ||
          "create"
      )
        .toLowerCase()
        .trim();
      const targetId = norm.id || norm.jobid || norm.target || norm.key;

      if (action === "delete" || action === "remove" || action === "archive") {
        if (!targetId) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Missing required 'id' or 'key' to delete a cron job or reminder.`,
              },
            ],
            isError: true,
          };
        }

        const delRes = await deleteCronJob(String(targetId).trim(), {
          ...storeOptions,
          hardDelete: Boolean(parseOptionalBoolean(norm.harddelete)),
        });

        if (!delRes.deleted || !delRes.job) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Cron job or reminder '${targetId}' was not found.`,
              },
            ],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text:
                `🗑️ **Cron Job / Reminder Deleted**\n\n` +
                `* **Title**: ${delRes.job.title}\n` +
                `* **Key**: \`${delRes.job.key}\` | **ID**: \`${delRes.job.id}\`\n` +
                `* **Status**: Removed from active schedule.`,
            },
          ],
        };
      }

      if (action === "pause" || action === "disable") {
        if (!targetId) {
          return {
            content: [{ type: "text", text: `❌ Missing required 'id' or 'key' to pause.` }],
            isError: true,
          };
        }
        const job = await updateCronJob(String(targetId).trim(), { enabled: false }, storeOptions);
        return {
          content: [
            {
              type: "text",
              text: `⏸️ **Cron Job Paused**\n\n${formatCronJobMarkdown(job)}`,
            },
          ],
        };
      }

      if (action === "resume" || action === "enable") {
        if (!targetId) {
          return {
            content: [{ type: "text", text: `❌ Missing required 'id' or 'key' to resume.` }],
            isError: true,
          };
        }
        const job = await updateCronJob(String(targetId).trim(), { enabled: true }, storeOptions);
        return {
          content: [
            {
              type: "text",
              text: `▶️ **Cron Job Resumed**\n\n${formatCronJobMarkdown(job)}`,
            },
          ],
        };
      }

      if (action === "snooze") {
        if (!targetId) {
          return {
            content: [{ type: "text", text: `❌ Missing required 'id' or 'key' to snooze.` }],
            isError: true,
          };
        }
        const duration = String(norm.duration || norm.runat || "+15m").trim();
        const snz = await snoozeCronJob(String(targetId).trim(), duration, storeOptions);
        return {
          content: [
            {
              type: "text",
              text:
                `⏰ **${snz.createdFollowup ? "Follow-up Snooze Reminder Created" : "Reminder Snoozed"}**\n\n` +
                `${formatCronJobMarkdown(snz.job)}`,
            },
          ],
        };
      }

      if (action === "trigger" || action === "run") {
        if (!targetId) {
          return {
            content: [{ type: "text", text: `❌ Missing required 'id' or 'key' to trigger.` }],
            isError: true,
          };
        }
        const res = await triggerCronJobNow(String(targetId).trim(), {
          ...context.cronDispatchOptions,
          storeOptions,
          dryRun: Boolean(parseOptionalBoolean(norm.dryrun)),
        });
        if (res.status === "error") {
          return {
            content: [
              {
                type: "text",
                text: `❌ Failed to execute cron job '${targetId}': ${res.error}`,
              },
            ],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: "text",
              text:
                `⚡ **Cron Job Triggered${res.dryRun ? " (Dry Run)" : ""}**\n\n` +
                `* **Job**: ${res.title} (\`${res.key}\`)\n` +
                `* **Status**: \`${res.status}\`${res.suppressedReason ? ` (${res.suppressedReason})` : ""}\n` +
                `* **Delivered Channels**: ${res.deliveredChannels.length > 0 ? res.deliveredChannels.join(", ") : "none"}\n` +
                `* **Output Preview**:\n${res.outputPreview || "_Completed_"}`,
            },
          ],
        };
      }

      if (action === "update") {
        if (!targetId) {
          return {
            content: [{ type: "text", text: `❌ Missing required 'id' or 'key' to update.` }],
            isError: true,
          };
        }
        const messagePatch = norm.message ?? norm.text ?? norm.content ?? norm.prompt ?? norm.reminder;
        const schedulePatch = norm.schedule ?? norm.cron ?? norm.cronexpression;
        const runAtPatch = norm.runat ?? norm.at ?? norm.when ?? norm.time;
        const intervalPatch = norm.interval ?? norm.intervalminutes;

        const job = await updateCronJob(
          String(targetId).trim(),
          {
            key: norm.newkey ? String(norm.newkey).trim() : undefined,
            title: (norm.title ?? norm.name) !== undefined ? String(norm.title ?? norm.name) : undefined,
            scheduleType: norm.scheduletype ? String(norm.scheduletype).trim() as any : undefined,
            schedule: schedulePatch !== undefined ? String(schedulePatch).trim() : undefined,
            interval: intervalPatch !== undefined ? intervalPatch : undefined,
            runAt: runAtPatch !== undefined ? String(runAtPatch).trim() : undefined,
            timezone: norm.timezone ? String(norm.timezone).trim() : undefined,
            activeWindow: norm.activewindow,
            quietHours: norm.quiethours,
            expiresAt: norm.expiresat !== undefined ? (norm.expiresat ? String(norm.expiresat).trim() : null) : undefined,
            jobType: norm.jobtype ? String(norm.jobtype).trim() as any : undefined,
            message: messagePatch !== undefined ? String(messagePatch) : undefined,
            channel: norm.channel ? String(norm.channel).trim() as any : undefined,
            contextSources: norm.contextsources,
            condition: norm.condition !== undefined ? (norm.condition ? String(norm.condition).trim() : null) : undefined,
            webhookUrl: norm.webhookurl !== undefined ? (norm.webhookurl ? String(norm.webhookurl).trim() : null) : undefined,
            webhookMethod: norm.webhookmethod ? String(norm.webhookmethod).toUpperCase().trim() as any : undefined,
            webhookHeaders: norm.webhookheaders,
            maxRuns: norm.maxruns !== undefined ? Number(norm.maxruns) : undefined,
            enabled: parseOptionalBoolean(norm.enabled),
          },
          storeOptions
        );

        return {
          content: [
            {
              type: "text",
              text: `✅ **Cron Job / Reminder Updated**\n\n${formatCronJobMarkdown(job)}`,
            },
          ],
        };
      }

      // Default: create (or upsert)
      const message = String(norm.message ?? norm.text ?? norm.content ?? norm.prompt ?? norm.reminder ?? "").trim();
      const schedule = norm.schedule ?? norm.cron ?? norm.cronexpression;
      const runAt = norm.runat ?? norm.at ?? norm.when ?? norm.time;
      const interval = norm.interval ?? norm.intervalminutes;

      const created = await createCronJob(
        {
          key: norm.key ? String(norm.key).trim() : undefined,
          title: (norm.title || norm.name) ? String(norm.title || norm.name).trim() : undefined,
          userId: norm.userid ? String(norm.userid).trim() : undefined,
          scheduleType: norm.scheduletype ? String(norm.scheduletype).trim() as any : undefined,
          schedule: schedule ? String(schedule).trim() : undefined,
          interval,
          runAt: runAt ? String(runAt).trim() : undefined,
          timezone: norm.timezone ? String(norm.timezone).trim() : undefined,
          activeWindow: norm.activewindow,
          quietHours: norm.quiethours,
          expiresAt: norm.expiresat ? String(norm.expiresat).trim() : undefined,
          jobType: norm.jobtype ? String(norm.jobtype).trim() as any : undefined,
          message,
          channel: norm.channel ? String(norm.channel).trim() as any : undefined,
          contextSources: norm.contextsources,
          condition: norm.condition ? String(norm.condition).trim() : undefined,
          webhookUrl: norm.webhookurl ? String(norm.webhookurl).trim() : undefined,
          webhookMethod: norm.webhookmethod ? String(norm.webhookmethod).toUpperCase().trim() as any : undefined,
          webhookHeaders: norm.webhookheaders,
          maxRuns: norm.maxruns !== undefined ? Number(norm.maxruns) : undefined,
          enabled: parseOptionalBoolean(norm.enabled),
          upsert: Boolean(parseOptionalBoolean(norm.upsert)),
        },
        storeOptions
      );

      return {
        content: [
          {
            type: "text",
            text:
              `✅ **${created.updatedExisting ? "Cron Job Updated" : "Cron Job / Reminder Created"}**\n\n` +
              `${formatCronJobMarkdown(created.job)}`,
          },
        ],
      };
    }
    // 1. Tool: fabric_memory_read
    if (name === "fabric_memory_read") {
      const domain = norm.domain ? String(norm.domain).trim() : undefined;
      const key = norm.key ? String(norm.key).trim() : undefined;
      const query = (norm.query || norm.q || norm.search || norm.keyword)
        ? String(norm.query || norm.q || norm.search || norm.keyword).trim()
        : undefined;
      const type = norm.type ? String(norm.type).trim() : undefined;
      const rawLimit = norm.limit;
      const limit = rawLimit ? Math.min(Math.max(parseInt(String(rawLimit), 10) || 10, 1), 50) : 10;

      const records = await readMemoryRecords(
        {
          domain,
          key,
          query,
          type,
          limit,
        },
        context.memoryStoreOptions
      );

      if (records.length === 0) {
        const domainMsg = domain ? ` in domain '${domain}'` : "";
        const keyMsg = key ? ` with key '${key}'` : "";
        const queryMsg = query ? ` matching '${query}'` : "";
        return {
          content: [
            {
              type: "text",
              text: `No active memory records found${domainMsg}${keyMsg}${queryMsg}. You can save a memory or plan using 'fabric_memory_write'.`,
            },
          ],
        };
      }

      const formatted = records.map((r, idx) => {
        let itemText = `### ${idx + 1}. [${r.domain.toUpperCase()}] ${r.title}\n`;
        textItem: itemText += `* **Key**: \`${r.key}\` | **Type**: \`${r.type}\` | **Version**: \`v${r.version}\`\n`;
        itemText += `* **Updated**: \`${r.updatedAt || r.createdAt}\`\n`;
        if (r.notionUrl) {
          itemText += `* **📑 Notion Card**: [Open in Human Vault](${r.notionUrl})\n`;
        }
        if (r.sourceUrls && r.sourceUrls.length > 0) {
          itemText += `* **Citations**: ${r.sourceUrls.join(", ")}\n`;
        }
        itemText += `\n**Content**:\n${r.content}`;
        return itemText;
      });

      const response = `# 🧠 Fabric OS Working Memory (${records.length} active records)\n\n${formatted.join("\n\n---\n\n")}`;
      return {
        content: [{ type: "text", text: response }],
      };
    }

    // 2. Tool: fabric_memory_write
    if (name === "fabric_memory_write") {
      const isDelete =
        norm.action === "delete" ||
        norm.action === "archive" ||
        norm.delete === true ||
        norm.operation === "delete";

      if (isDelete) {
        const domain = String(norm.domain || "vitality").trim();
        const key = String(norm.key || "").trim();
        if (!key) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Missing required 'key' to delete from fabric_memory. Example: { action: "delete", key: "new_room_meal_prep", domain: "vitality" }`,
              },
            ],
            isError: true,
          };
        }

        const delRes = await deleteMemoryRecord(
          {
            domain,
            key,
            hardDelete: Boolean(norm.harddelete ?? norm.hard_delete),
          },
          context.memoryStoreOptions
        );

        return {
          content: [
            {
              type: "text",
              text: `🗑️ **Fabric Memory Deleted Successfully**\n\n* **Domain**: \`${delRes.domain}\`\n* **Key**: \`${delRes.key}\`\n* **Status**: Removed from active working memory (archived).\n\nTo restore or create a new entry for this key, simply call \`fabric_memory_write\` with new content.`,
            },
          ],
        };
      }

      const domain = String(norm.domain || "vitality").trim();
      const rawContent = norm.content || norm.text || norm.plan || norm.body || norm.notes || "";
      const content = String(rawContent).trim();

      if (!content) {
        return {
          content: [
            {
              type: "text",
              text: `❌ Missing content to save for 'fabric_memory_write'. Please provide the content or plan text.`,
            },
          ],
          isError: true,
        };
      }

      let title = String(norm.title || norm.name || "").trim();
      if (!title) {
        const firstLine = content.split("\n")[0].replace(/^[#*-\s]+/, "").slice(0, 80).trim();
        title = firstLine || `${domain.toUpperCase()} Plan`;
      }

      let key = String(norm.key || "").trim();
      if (!key) {
        key = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40) || `mem_${Date.now()}`;
      }

      let type = String(norm.type || "").toLowerCase().trim();
      if (!type || !["fact", "plan", "research", "commitment"].includes(type)) {
        type = content.toLowerCase().includes("plan") || content.toLowerCase().includes("prep") ? "plan" : "fact";
      }

      const sync_to_notion = Boolean(norm.synctonotion ?? norm.sync_to_notion ?? false);
      const rawSources = norm.sourceurls ?? norm.source_urls;
      const source_urls = Array.isArray(rawSources)
        ? rawSources
        : typeof rawSources === "string"
        ? [rawSources]
        : undefined;

      const res = await writeMemoryRecord(
        {
          domain,
          key,
          title,
          content,
          type,
          sync_to_notion,
          source_urls,
        },
        context.memoryStoreOptions
      );

      const r = res.record;
      let responseText = `✅ **Fabric Memory Updated Successfully**\n\n`;
      responseText += `* **Domain**: \`${r.domain}\`\n`;
      responseText += `* **Key**: \`${r.key}\`\n`;
      responseText += `* **Title**: ${r.title}\n`;
      responseText += `* **Type**: \`${r.type}\`\n`;
      responseText += `* **Version**: \`v${r.version}\`${res.supersededPrevious ? ` (Superseded previous v${res.previousVersion} — duplicate prevented)` : " (Initial version)"}\n`;
      responseText += `* **RAM Storage (Firestore)**: \`${r.id}\`\n`;
      if (r.notionUrl) {
        responseText += `* **Human Vault (Notion)**: 📓 [Open Synced Page](${r.notionUrl})\n`;
      } else if (sync_to_notion) {
        responseText += `* **Human Vault (Notion)**: ⚠️ Sync requested but Notion credentials are not configured or sync was bypassed.\n`;
      } else {
        responseText += `* **Human Vault (Notion)**: Not requested (retained in working RAM memory).\n`;
      }
      responseText += `\n---\n**Saved Content Preview**:\n${r.content.length > 500 ? r.content.slice(0, 500) + "..." : r.content}`;

      return {
        content: [{ type: "text", text: responseText }],
      };
    }

    // 3. Tool: fabric_search_knowledge
    const query = String(norm.query || norm.q || norm.search || norm.topic || norm.keywords || "").trim();
    const rawLimit = norm.limit;
    const limit = rawLimit ? Math.min(Math.max(parseInt(String(rawLimit), 10) || 8, 1), 25) : 8;
    const categoryFilter = norm.category ? String(norm.category).toLowerCase().trim() : undefined;

    const result = await searchGraph(query || "vitality focus systems", limit * 2);
    let nodes = result.nodes || [];

    if (categoryFilter) {
      nodes = nodes.filter((n) => {
        const cat = String(n.properties?.category || "").toLowerCase();
        return cat === categoryFilter || n.type === categoryFilter;
      });
    }

    const topNodes = nodes.slice(0, limit);

    if (topNodes.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: `No direct knowledge vault items found matching query: "${query}". Try related keywords or browse topic clusters.`,
          },
        ],
      };
    }

    const formatted = topNodes.map((n, idx) => {
      const props = n.properties || {};
      const sourceUrl = (props.sourceUrl as string) || "";
      const notionUrl = (props.notionUrl as string) || "";
      const tgUrl =
        getVaultTelegramUrl(sourceUrl) ||
        (props.telegramStreamUrl as string) ||
        (props.telegramUrl as string) ||
        null;
      const tags = Array.isArray(props.tags) ? props.tags.join(", ") : "";

      let itemText = `### ${idx + 1}. ${n.label}\n`;
      itemText += `* **Type**: \`${n.type}\` | **Category**: \`${props.category || "general"}\`\n`;
      if (n.description) itemText += `* **Summary**: ${n.description}\n`;
      if (props.actionableTakeaway) itemText += `* **Actionable Takeaway**: ${props.actionableTakeaway}\n`;
      if (tags) itemText += `* **Tags**: \`${tags}\`\n`;
      if (tgUrl) itemText += `* **🎬 Stream Playable Video**: [Telegram Vault Cloud](${tgUrl})\n`;
      if (notionUrl) itemText += `* **📑 Notion Card**: [Notion Page](${notionUrl})\n`;
      if (sourceUrl) itemText += `* **Original Source**: [Instagram Reel](${sourceUrl})\n`;

      return itemText;
    });

    const clustersInfo = (result.relevantClusters || [])
      .slice(0, 3)
      .map((c) => `- **${c.label}**: ${c.coreTheme}`)
      .join("\n");

    let response = `Found **${topNodes.length}** high-signal items in The Fabric Knowledge Base for \`${query}\`:\n\n${formatted.join("\n\n")}`;
    if (clustersInfo) {
      response += `\n\n---\n**Relevant Knowledge Clusters:**\n${clustersInfo}`;
    }

    return {
      content: [{ type: "text", text: response }],
    };
  } catch (err: any) {
    return {
      content: [
        {
          type: "text",
          text: `❌ Error executing tool '${name}': ${err.message || String(err)}`,
        },
      ],
      isError: true,
    };
  }
}
