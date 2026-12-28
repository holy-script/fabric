import { Client } from "@notionhq/client";
import type { KnowledgeItem } from "../db/types.js";

interface NotionDatabaseInfo {
  id: string;
  title: string;
  url: string;
  properties: Record<string, any>;
}

interface NotionDBSchema {
  titleKey: string;
  categoryKey: string;
  tagsKey: string;
  takeawayKey: string;
  dateKey: string | null;
}

let cachedSchema: {
  dbId: string;
  schema: NotionDBSchema;
  fetchedAt: number;
} | null = null;

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Checks if Notion credentials and database ID are configured in environment variables.
 */
export function isNotionConfigured(): boolean {
  return Boolean(
    process.env.NOTION_API_KEY?.trim() && process.env.NOTION_DATABASE_ID?.trim()
  );
}

/**
 * Normalizes the database ID in case user provides dashed UUID or full URL.
 */
export function getNotionDatabaseId(): string {
  let raw = process.env.NOTION_DATABASE_ID?.trim() || "";
  if (raw.includes("notion.so/")) {
    const urlParts = raw.split("?")[0].split("/");
    raw = urlParts[urlParts.length - 1] || raw;
  }
  return raw.replace(/-/g, "");
}

function getNotionApiKey(): string {
  return process.env.NOTION_API_KEY?.trim() || "";
}

function getNotionHeaders() {
  return {
    Authorization: `Bearer ${getNotionApiKey()}`,
    "Notion-Version": "2022-06-28",
    "Content-Type": "application/json",
  };
}

/**
 * Resolves database property keys to match the user's Notion database schema.
 */
function resolveSchemaKeys(properties: Record<string, any>): NotionDBSchema {
  let titleKey = "Name";
  let categoryKey = "Category";
  let tagsKey = "Tags";
  let takeawayKey = "Takeaway";
  let dateKey: string | null = null;

  for (const [name, prop] of Object.entries(properties)) {
    const type = prop.type;
    const lower = name.toLowerCase();

    if (type === "title") {
      titleKey = name;
    } else if (type === "select" && (lower === "category" || lower === "type")) {
      categoryKey = name;
    } else if (type === "multi_select" && (lower === "tags" || lower === "tag")) {
      tagsKey = name;
    } else if (
      type === "rich_text" &&
      (lower === "takeaway" ||
        lower === "actionable takeaway" ||
        lower === "actionable_takeaway" ||
        lower === "takeaways")
    ) {
      takeawayKey = name;
    } else if (
      type === "date" &&
      (lower === "date" || lower === "timestamp" || lower === "created")
    ) {
      dateKey = name;
    }
  }

  return { titleKey, categoryKey, tagsKey, takeawayKey, dateKey };
}

/**
 * Fetches database metadata and properties from the Notion API.
 */
export async function getNotionDatabaseInfo(): Promise<NotionDatabaseInfo> {
  if (!isNotionConfigured()) {
    throw new Error(
      "Notion is not configured. Missing NOTION_API_KEY or NOTION_DATABASE_ID."
    );
  }

  const databaseId = getNotionDatabaseId();
  const res = await fetch(`https://api.notion.com/v1/databases/${databaseId}`, {
    method: "GET",
    headers: getNotionHeaders(),
  });

  if (!res.ok) {
    const errorBody = await res.text();
    throw new Error(`Notion API returned HTTP ${res.status}: ${errorBody}`);
  }

  const data = (await res.json()) as any;
  const title =
    data.title?.map((t: any) => t.plain_text).join("") || "Untitled Database";

  return {
    id: data.id,
    title,
    url: data.url || `https://www.notion.so/${data.id.replace(/-/g, "")}`,
    properties: data.properties || {},
  };
}

async function getSchema(databaseId: string): Promise<NotionDBSchema> {
  const now = Date.now();
  if (
    cachedSchema &&
    cachedSchema.dbId === databaseId &&
    now - cachedSchema.fetchedAt < CACHE_TTL_MS
  ) {
    return cachedSchema.schema;
  }

  try {
    const info = await getNotionDatabaseInfo();
    const schema = resolveSchemaKeys(info.properties);
    cachedSchema = { dbId: databaseId, schema, fetchedAt: now };
    return schema;
  } catch (err) {
    console.warn("Could not fetch Notion database schema, using fallback defaults:", err);
    return {
      titleKey: "Name",
      categoryKey: "Category",
      tagsKey: "Tags",
      takeawayKey: "Takeaway",
      dateKey: "Date",
    };
  }
}

function formatCategory(category: string): string {
  switch (category.toLowerCase()) {
    case "win":
      return "Win";
    case "gotcha":
      return "Gotcha";
    case "tool":
      return "Tool";
    case "strategy":
      return "Strategy";
    case "insight":
      return "Insight";
    default:
      return category.charAt(0).toUpperCase() + category.slice(1);
  }
}

function getCategoryEmoji(category: string): string {
  switch (category.toLowerCase()) {
    case "win":
      return "🏆";
    case "gotcha":
      return "⚠️";
    case "tool":
      return "🛠️";
    case "strategy":
      return "♟️";
    case "insight":
      return "💡";
    default:
      return "📌";
  }
}

/**
 * Creates a page in the Notion database corresponding to a KnowledgeItem.
 *
 * Properties populated:
 * - Title (Name)
 * - Category (select: Win, Gotcha, Tool, Strategy, Insight)
 * - Tags (multi-select)
 * - Actionable Takeaway / Takeaway (rich text)
 * - Date (if present in schema)
 *
 * Children blocks:
 * - Content paragraphs
 * - Actionable Takeaway callout box
 */
export async function syncKnowledgeItemToNotion(
  item: KnowledgeItem
): Promise<{ id: string; url: string }> {
  if (!isNotionConfigured()) {
    throw new Error(
      "Notion is not configured. Missing NOTION_API_KEY or NOTION_DATABASE_ID."
    );
  }

  const databaseId = getNotionDatabaseId();
  const schema = await getSchema(databaseId);

  const properties: Record<string, any> = {
    [schema.titleKey]: {
      title: [
        {
          type: "text",
          text: {
            content: (item.title || "Untitled Knowledge Item").slice(0, 2000),
          },
        },
      ],
    },
    [schema.categoryKey]: {
      select: {
        name: formatCategory(item.category),
      },
    },
    [schema.tagsKey]: {
      multi_select: (item.tags || [])
        .map((tag) => ({
          name: tag.replace(/,/g, "").trim().slice(0, 100),
        }))
        .filter((t) => t.name.length > 0),
    },
  };

  if (item.actionableTakeaway && schema.takeawayKey) {
    properties[schema.takeawayKey] = {
      rich_text: [
        {
          type: "text",
          text: {
            content: item.actionableTakeaway.slice(0, 2000),
          },
        },
      ],
    };
  }

  if (schema.dateKey) {
    const timestamp =
      item.timestamp instanceof Date
        ? item.timestamp
        : new Date(item.timestamp || Date.now());
    properties[schema.dateKey] = {
      date: {
        start: timestamp.toISOString().split("T")[0],
      },
    };
  }

  // Children blocks: Content paragraphs + callout for takeaway
  const children: any[] = [];

  if (item.sourceUrl) {
    children.push({
      object: "block",
      type: "paragraph",
      paragraph: {
        rich_text: [
          {
            type: "text",
            text: {
              content: "🔗 Source: " + item.sourceUrl,
              link: { url: item.sourceUrl },
            },
          },
          ...(item.author
            ? [
                {
                  type: "text",
                  text: { content: ` | Creator: @${item.author}` },
                },
              ]
            : []),
        ],
      },
    });
  }

  if (item.content) {
    const paragraphs = item.content
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (paragraphs.length === 0 && item.content.trim().length > 0) {
      paragraphs.push(item.content.trim());
    }

    for (const paragraph of paragraphs) {
      children.push({
        object: "block",
        type: "paragraph",
        paragraph: {
          rich_text: [
            {
              type: "text",
              text: {
                content: paragraph.slice(0, 2000),
              },
            },
          ],
        },
      });
    }
  }

  if (item.actionableTakeaway) {
    children.push({
      object: "block",
      type: "callout",
      callout: {
        icon: {
          type: "emoji",
          emoji: "💡",
        },
        rich_text: [
          {
            type: "text",
            text: {
              content: `Actionable Takeaway: ${item.actionableTakeaway.slice(0, 1980)}`,
            },
          },
        ],
      },
    });
  }

  if (item.streamUrl) {
    children.push({
      object: "block",
      type: "callout",
      callout: {
        icon: {
          type: "emoji",
          emoji: "🎬",
        },
        rich_text: [
          {
            type: "text",
            text: {
              content: "Direct Stream Playback: " + item.streamUrl,
              link: { url: item.streamUrl },
            },
          },
        ],
      },
    });
  }

  if (item.userConclusions) {
    children.push({
      object: "block",
      type: "callout",
      callout: {
        icon: {
          type: "emoji",
          emoji: "🧠",
        },
        rich_text: [
          {
            type: "text",
            text: {
              content: `My Personal Synthesis: ${item.userConclusions.slice(0, 1980)}`,
            },
          },
        ],
      },
    });
  }

  const response = await fetch("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: getNotionHeaders(),
    body: JSON.stringify({
      parent: {
        database_id: databaseId,
      },
      icon: {
        type: "emoji",
        emoji: getCategoryEmoji(item.category),
      },
      properties,
      children: children.length > 0 ? children : undefined,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Notion API error (${response.status}): ${errorBody}`);
  }

  const data = (await response.json()) as any;
  return {
    id: data.id,
    url: data.url || `https://www.notion.so/${data.id.replace(/-/g, "")}`,
  };
}

/**
 * Appends a personal user reflection block to an existing Notion Knowledge Garden page.
 */
export async function appendReflectionToNotionPage(
  pageIdOrUrl: string,
  reflectionText: string
): Promise<void> {
  if (!isNotionConfigured()) return;

  // Extract page ID from URL or raw UUID
  let cleanId = pageIdOrUrl;
  if (pageIdOrUrl.includes("notion.so/") || pageIdOrUrl.includes("notion.com/")) {
    const parts = pageIdOrUrl.split("?")[0].split("-");
    cleanId = parts[parts.length - 1] || pageIdOrUrl;
  }
  cleanId = cleanId.replace(/-/g, "");

  try {
    const res = await fetch(`https://api.notion.com/v1/blocks/${cleanId}/children`, {
      method: "PATCH",
      headers: getNotionHeaders(),
      body: JSON.stringify({
        children: [
          {
            object: "block",
            type: "callout",
            callout: {
              icon: { type: "emoji", emoji: "🧠" },
              rich_text: [
                {
                  type: "text",
                  text: {
                    content: `My Personal Synthesis: ${reflectionText.slice(0, 1980)}`,
                  },
                },
              ],
            },
          },
        ],
      }),
    });

    if (!res.ok) {
      console.warn("Could not append reflection to Notion page:", await res.text());
    }
  } catch (err) {
    console.warn("Failed to append reflection block to Notion:", err);
  }
}

let cachedClient: { key: string; client: Client } | null = null;
let cachedDataSourceId: { dbId: string; dsId: string; fetchedAt: number } | null = null;

/**
 * Returns an official @notionhq/client SDK instance when NOTION_API_KEY is configured.
 */
export function getNotionClient(): Client | null {
  const key = getNotionApiKey();
  if (!key) return null;
  if (cachedClient && cachedClient.key === key) {
    return cachedClient.client;
  }
  const client = new Client({ auth: key });
  cachedClient = { key, client };
  return client;
}

export interface NotionVaultItem {
  id: string;
  title: string;
  type: string;
  description: string;
  quadrant: string;
  category: string;
  tags: string[];
  takeaway: string;
  sourceUrl: string;
  notionUrl: string;
  telegramUrl: string;
  author: string;
  source: "notion";
  updatedAt: string;
}

function extractPlainText(prop: any): string {
  if (!prop) return "";
  if (Array.isArray(prop.title)) return prop.title.map((t: any) => t.plain_text || "").join("").trim();
  if (Array.isArray(prop.rich_text)) return prop.rich_text.map((t: any) => t.plain_text || "").join("").trim();
  if (prop.select?.name) return String(prop.select.name).trim();
  if (prop.status?.name) return String(prop.status.name).trim();
  if (prop.url) return String(prop.url).trim();
  return "";
}

function mapNotionPageToVaultItem(page: any): NotionVaultItem {
  const props = page?.properties || {};
  let title = "";
  let category = "";
  let quadrant = "";
  let takeaway = "";
  let description = "";
  let sourceUrl = "";
  let author = "";
  const tags: string[] = [];

  for (const [name, prop] of Object.entries<any>(props)) {
    const lower = name.toLowerCase();
    if (prop?.type === "title" && !title) {
      title = extractPlainText(prop);
    } else if (prop?.type === "select") {
      if (lower.includes("quadrant")) quadrant = extractPlainText(prop);
      else if (lower.includes("category") || lower.includes("type")) category = extractPlainText(prop);
    } else if (prop?.type === "multi_select") {
      if (lower.includes("tag")) {
        for (const t of prop.multi_select || []) {
          if (t?.name) tags.push(String(t.name));
        }
      }
    } else if (prop?.type === "rich_text") {
      const txt = extractPlainText(prop);
      if (lower.includes("takeaway")) takeaway = txt;
      else if (lower.includes("summary") || lower.includes("description") || lower.includes("note")) description = txt;
      else if (lower.includes("author") || lower.includes("creator")) author = txt;
    } else if (prop?.type === "url") {
      if (lower.includes("source") || lower.includes("link") || lower.includes("url")) {
        sourceUrl = extractPlainText(prop);
      }
    }
  }

  const pageId = String(page?.id || "");
  const cleanId = pageId.replace(/-/g, "");
  return {
    id: `notion_${cleanId}`,
    title: title || "Untitled Notion Page",
    type: category ? category.toLowerCase() : "note",
    description: description || takeaway || "",
    quadrant: quadrant || "",
    category: category || "Notion",
    tags,
    takeaway: takeaway || description || "",
    sourceUrl,
    notionUrl: page?.url || (cleanId ? `https://www.notion.so/${cleanId}` : ""),
    telegramUrl: "",
    author,
    source: "notion",
    updatedAt: String(page?.last_edited_time || page?.created_time || new Date().toISOString()),
  };
}

/**
 * Queries the configured Notion knowledge database via official @notionhq/client SDK.
 * Supports v5 `dataSources.query` (resolved via `databases.retrieve`) and falls back to `search`.
 */
export async function queryNotionKnowledgeDatabase(options: {
  query?: string;
  category?: string;
  limit?: number;
  startCursor?: string;
} = {}): Promise<{ items: NotionVaultItem[]; nextCursor: string | null; hasMore: boolean }> {
  const client = getNotionClient();
  if (!client || !isNotionConfigured()) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const dbId = getNotionDatabaseId();
  const limit = Math.max(1, Math.min(100, options.limit ?? 30));
  const q = (options.query || "").trim().toLowerCase();
  const cat = (options.category || "").trim().toLowerCase();

  try {
    let dataSourceId: string | null = null;
    if (cachedDataSourceId && cachedDataSourceId.dbId === dbId && Date.now() - cachedDataSourceId.fetchedAt < CACHE_TTL_MS) {
      dataSourceId = cachedDataSourceId.dsId;
    } else if (typeof (client as any).databases?.retrieve === "function") {
      try {
        const dbInfo = (await (client as any).databases.retrieve({ database_id: dbId })) as any;
        const firstDs = dbInfo?.data_sources?.[0]?.id;
        if (firstDs) {
          dataSourceId = String(firstDs);
          cachedDataSourceId = { dbId, dsId: dataSourceId, fetchedAt: Date.now() };
        }
      } catch {
        // Fallback below
      }
    }

    let response: any = null;
    if (dataSourceId && typeof (client as any).dataSources?.query === "function") {
      response = await (client as any).dataSources.query({
        data_source_id: dataSourceId,
        page_size: limit,
        start_cursor: options.startCursor || undefined,
      });
    } else if (typeof (client as any).databases?.query === "function") {
      response = await (client as any).databases.query({
        database_id: dbId,
        page_size: limit,
        start_cursor: options.startCursor || undefined,
      });
    } else {
      response = await client.search({
        query: options.query?.trim() || undefined,
        filter: { property: "object", value: "page" },
        page_size: limit,
        start_cursor: options.startCursor || undefined,
      });
    }

    let items = ((response?.results || []) as any[])
      .filter((r) => r?.object === "page")
      .map(mapNotionPageToVaultItem);

    if (q) {
      items = items.filter((it) =>
        `${it.title} ${it.description} ${it.takeaway} ${it.category} ${it.tags.join(" ")}`.toLowerCase().includes(q)
      );
    }
    if (cat) {
      items = items.filter((it) => it.category.toLowerCase() === cat || it.type.toLowerCase() === cat);
    }

    return {
      items,
      nextCursor: response?.next_cursor || null,
      hasMore: Boolean(response?.has_more),
    };
  } catch (err) {
    console.warn("[Notion SDK] queryNotionKnowledgeDatabase failed:", err instanceof Error ? err.message : err);
    return { items: [], nextCursor: null, hasMore: false };
  }
}

function normalizeNotionPageId(pageIdOrUrl: string): string {
  let raw = String(pageIdOrUrl || "").trim();
  if (raw.startsWith("notion_")) raw = raw.slice("notion_".length);
  if (raw.includes("notion.so/") || raw.includes("notion.com/")) {
    const seg = raw.split("?")[0].split("#")[0].split("/").pop() || raw;
    const parts = seg.split("-");
    raw = parts[parts.length - 1] || seg;
  }
  return raw.replace(/[^a-fA-F0-9]/g, "");
}

function richTextToMarkdown(rich: any[]): string {
  if (!Array.isArray(rich)) return "";
  return rich
    .map((t) => {
      let text = String(t?.plain_text || "");
      if (!text) return "";
      const ann = t?.annotations || {};
      if (ann.code) text = `\`${text}\``;
      if (ann.bold) text = `**${text}**`;
      if (ann.italic) text = `*${text}*`;
      const href = t?.href || t?.text?.link?.url;
      if (href) text = `[${text}](${href})`;
      return text;
    })
    .join("");
}

/**
 * Fetches Notion page child blocks via @notionhq/client and converts them to clean Markdown.
 */
export async function fetchNotionPageMarkdown(
  pageIdOrUrl: string
): Promise<{ ok: boolean; pageId: string; markdown: string; error?: string }> {
  const client = getNotionClient();
  const pageId = normalizeNotionPageId(pageIdOrUrl);
  if (!client || !isNotionConfigured()) {
    return { ok: false, pageId, markdown: "", error: "Notion is not configured." };
  }
  if (!pageId) {
    return { ok: false, pageId, markdown: "", error: "Invalid Notion page ID or URL." };
  }

  try {
    const resp = await client.blocks.children.list({ block_id: pageId, page_size: 100 });
    const lines: string[] = [];
    for (const block of (resp.results || []) as any[]) {
      const type = block?.type;
      const body = block?.[type];
      if (!body) continue;
      switch (type) {
        case "heading_1":
          lines.push(`# ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "heading_2":
          lines.push(`## ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "heading_3":
          lines.push(`### ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "paragraph": {
          const txt = richTextToMarkdown(body.rich_text);
          if (txt) lines.push(txt);
          break;
        }
        case "bulleted_list_item":
          lines.push(`- ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "numbered_list_item":
          lines.push(`1. ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "to_do":
          lines.push(`- [${body.checked ? "x" : " "}] ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "quote":
          lines.push(`> ${richTextToMarkdown(body.rich_text)}`);
          break;
        case "callout":
          lines.push(`> ${body.icon?.emoji ? body.icon.emoji + " " : ""}${richTextToMarkdown(body.rich_text)}`);
          break;
        case "code":
          lines.push(`\`\`\`${body.language || ""}\n${richTextToMarkdown(body.rich_text)}\n\`\`\``);
          break;
        case "divider":
          lines.push("---");
          break;
        default: {
          const fallbackTxt = body.rich_text ? richTextToMarkdown(body.rich_text) : "";
          if (fallbackTxt) lines.push(fallbackTxt);
        }
      }
    }
    return {
      ok: true,
      pageId,
      markdown: lines.join("\n\n").trim() || "*This Notion page has no body blocks yet.*",
    };
  } catch (err) {
    return {
      ok: false,
      pageId,
      markdown: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Appends a media stream playback link/embed to an existing Notion Knowledge Garden page.
 */
export async function appendMediaStreamToNotionPage(
  pageIdOrUrl: string,
  streamUrl: string,
  mediaType: "video" | "audio" = "video"
): Promise<void> {
  if (!isNotionConfigured()) return;

  let cleanId = pageIdOrUrl;
  if (pageIdOrUrl.includes("notion.so/") || pageIdOrUrl.includes("notion.com/")) {
    const parts = pageIdOrUrl.split("?")[0].split("-");
    cleanId = parts[parts.length - 1] || pageIdOrUrl;
  }
  cleanId = cleanId.replace(/-/g, "");

  const children: any[] = [];

  if (mediaType === "video") {
    children.push({
      object: "block",
      type: "video",
      video: {
        type: "external",
        external: {
          url: streamUrl,
        },
      },
    });
  }

  children.push({
    object: "block",
    type: "callout",
    callout: {
      icon: { type: "emoji", emoji: mediaType === "audio" ? "🎵" : "🎬" },
      rich_text: [
        {
          type: "text",
          text: {
            content: `Archived ${mediaType === "audio" ? "Audio" : "Video"} Stream: `,
          },
        },
        {
          type: "text",
          text: {
            content: streamUrl,
            link: { url: streamUrl },
          },
        },
      ],
    },
  });

  try {
    const res = await fetch(`https://api.notion.com/v1/blocks/${cleanId}/children`, {
      method: "PATCH",
      headers: getNotionHeaders(),
      body: JSON.stringify({ children }),
    });

    if (!res.ok) {
      // In case video block format wasn't accepted, retry with callout block only
      if (mediaType === "video") {
        await fetch(`https://api.notion.com/v1/blocks/${cleanId}/children`, {
          method: "PATCH",
          headers: getNotionHeaders(),
          body: JSON.stringify({ children: [children[1]] }),
        });
      }
    }
  } catch (err) {
    console.warn("Failed to append media stream block to Notion:", err);
  }
}
