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
import { readMemoryRecords, writeMemoryRecord, type MemoryDomain, type MemoryType } from "../db/memory.js";

const DEFAULT_USER_ID = process.env.TELEGRAM_USER_ID || "1131646846";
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
  },
  {
    name: "fabric_memory_read",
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
  },
  {
    name: "fabric_memory_write",
    description:
      "Save or update an atomic memory record, active plan, commitment, or research brief in Fabric OS working memory. Upserts by domain + key: automatically marks previous versions for that key as superseded, incrementing version and preventing duplicate bloat. Optionally syncs deep research or finalized plans to Notion Human Vault.",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description:
            "Target domain slice: 'ops' | 'vitality' | 'study' | 'business' | 'research' | 'core'",
        },
        key: {
          type: "string",
          description:
            "Unique programmatic key for this memory within the domain (e.g. 'new_room_meal_prep', 'voice_ai_stack', 'morning_routine')",
        },
        title: {
          type: "string",
          description: "Human-readable descriptive title for the memory entry",
        },
        content: {
          type: "string",
          description:
            "The full markdown content, structured plan, key facts, recipe list, or research synthesis",
        },
        type: {
          type: "string",
          enum: ["fact", "plan", "research", "commitment"],
          description: "Memory type category: 'fact' | 'plan' | 'research' | 'commitment'",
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
      required: ["domain", "key", "title", "content", "type"],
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

export async function executeFabricTool(name: string, args: Record<string, any> = {}): Promise<{
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
}> {
  const activeToolNames = ["fabric_search_knowledge", "fabric_memory_read", "fabric_memory_write"];

  // Guard: Check if tool is active
  if (!activeToolNames.includes(name)) {
    return {
      content: [
        {
          type: "text",
          text: `⚠️ Tool '${name}' is currently inactive / under testing. Currently active tools: 'fabric_search_knowledge', 'fabric_memory_read', 'fabric_memory_write'.`,
        },
      ],
      isError: true,
    };
  }

  try {
    // 1. Tool: fabric_memory_read
    if (name === "fabric_memory_read") {
      const records = await readMemoryRecords({
        domain: args.domain,
        query: args.query,
        type: args.type,
        limit: args.limit,
      });

      if (records.length === 0) {
        const domainMsg = args.domain ? ` in domain '${args.domain}'` : "";
        const queryMsg = args.query ? ` matching '${args.query}'` : "";
        return {
          content: [
            {
              type: "text",
              text: `No active memory records found${domainMsg}${queryMsg}. You can save a memory or plan using 'fabric_memory_write'.`,
            },
          ],
        };
      }

      const formatted = records.map((r, idx) => {
        let itemText = `### ${idx + 1}. [${r.domain.toUpperCase()}] ${r.title}\n`;
        itemText += `* **Key**: \`${r.key}\` | **Type**: \`${r.type}\` | **Version**: \`v${r.version}\`\n`;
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
      const { domain, key, title, content, type, sync_to_notion, source_urls } = args;

      if (!domain || !key || !title || !content || !type) {
        return {
          content: [
            {
              type: "text",
              text: `❌ Missing required arguments for 'fabric_memory_write'. Required: domain, key, title, content, type.`,
            },
          ],
          isError: true,
        };
      }

      const res = await writeMemoryRecord({
        domain: String(domain),
        key: String(key),
        title: String(title),
        content: String(content),
        type: String(type),
        sync_to_notion: Boolean(sync_to_notion),
        source_urls: Array.isArray(source_urls) ? source_urls : undefined,
      });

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
    const query = String(args.query || "");
    const limit = typeof args.limit === "number" ? Math.min(args.limit, 25) : 8;
    const categoryFilter = args.category ? String(args.category).toLowerCase() : undefined;

    const result = await searchGraph(query, limit * 2);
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
      const tgUrl = getVaultTelegramUrl(sourceUrl);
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
