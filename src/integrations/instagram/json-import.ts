/**
 * Shared Instagram Saved Reels JSON Export Parser & Batch Importer Helpers
 *
 * Supports:
 * 1. Modern Meta export with `label_values` (2024-2026 schema)
 * 2. Legacy `{ saved_saved_media: [...] }` with `string_map_data`
 * 3. Flat arrays of URLs or normalized `{ url, title, author, caption, savedAt }` items
 */

export interface ParsedReelItem {
  url: string;
  caption: string;
  title?: string;
  author?: string;
  timestamp?: number;
  savedAt?: Date;
}

/**
 * Normalizes an Instagram reel/post URL to a canonical https://www.instagram.com/(reel|p)/CODE/ form.
 */
export function normalizeInstagramReelUrl(raw: string): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const match = trimmed.match(/instagram\.com\/(reels?|p|tv)\/([A-Za-z0-9_-]+)/i);
  if (match) {
    const kind = match[1].toLowerCase().startsWith("reel") ? "reel" : match[1].toLowerCase();
    return `https://www.instagram.com/${kind}/${match[2]}/`;
  }
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname.includes("instagram.com")) return "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/?$/, "/");
  } catch {
    return trimmed.includes("instagram.com/") ? trimmed.split("?")[0] : "";
  }
}

/**
 * Universal Instagram export parser supporting modern `label_values`, legacy `saved_saved_media`,
 * and flat arrays of strings or pre-normalized objects.
 */
export function parseInstagramExport(rawJson: any): ParsedReelItem[] {
  const items: ParsedReelItem[] = [];
  const seenUrls = new Set<string>();

  function registerItem(
    url: string,
    caption?: string,
    title?: string,
    author?: string,
    timestamp?: number | string
  ) {
    if (!url || typeof url !== "string") return;
    if (!url.includes("instagram.com/")) return;

    const cleanUrl = normalizeInstagramReelUrl(url);
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);

    let savedAt: Date | undefined;
    let tsNum: number | undefined;
    if (typeof timestamp === "number" && Number.isFinite(timestamp)) {
      tsNum = timestamp > 1e12 ? Math.floor(timestamp / 1000) : timestamp;
      savedAt = new Date(tsNum * 1000);
    } else if (typeof timestamp === "string") {
      const parsed = Date.parse(timestamp);
      if (!isNaN(parsed)) {
        savedAt = new Date(parsed);
        tsNum = Math.floor(parsed / 1000);
      }
    }

    items.push({
      url: cleanUrl,
      caption: caption?.trim() || "",
      title: title?.trim() || undefined,
      author: author?.trim() || undefined,
      timestamp: tsNum,
      savedAt: savedAt && !isNaN(savedAt.getTime()) ? savedAt : undefined,
    });
  }

  if (Array.isArray(rawJson)) {
    for (const entry of rawJson) {
      if (typeof entry === "string") {
        registerItem(entry);
        continue;
      }
      if (!entry || typeof entry !== "object") continue;

      let url = "";
      let caption = "";
      let title = "";
      let author = "";
      const timestamp = entry.timestamp ?? entry.savedAt;

      // Pre-normalized batch item
      if (typeof entry.url === "string" && entry.url.includes("instagram.com/")) {
        registerItem(entry.url, entry.caption, entry.title, entry.author, timestamp);
        continue;
      }

      // Modern format: label_values
      if (Array.isArray(entry.label_values)) {
        for (const lv of entry.label_values) {
          if (lv.label === "URL") {
            url = lv.value || lv.href || "";
          } else if (lv.label === "Caption" && lv.value) {
            caption = lv.value;
          } else if (lv.label === "Title" && lv.value) {
            title = lv.value;
          } else if (lv.title === "Owner" && Array.isArray(lv.dict)) {
            for (const d of lv.dict) {
              if (Array.isArray(d.dict)) {
                for (const sub of d.dict) {
                  if (sub.label === "Username" && sub.value) author = sub.value;
                  else if (sub.label === "Name" && sub.value && !author) author = sub.value;
                }
              }
            }
          }
        }
      }

      // Legacy format fallback: string_map_data
      if (!url && entry.string_map_data) {
        const sm = entry.string_map_data;
        url = sm.URL?.value || sm.URL?.href || sm.Link?.value || entry.url || entry.href || "";
        title = entry.title || "";
        author = entry.title || sm["Account name"]?.value || "";
        const savedOn = sm["Saved on"]?.timestamp || sm["Saved on"]?.value;
        registerItem(url, caption, title, author, savedOn || timestamp);
        continue;
      }

      registerItem(url, caption, title, author, timestamp);
    }
    return items;
  }

  // Legacy { saved_saved_media: [ ... ] }
  if (rawJson && typeof rawJson === "object" && Array.isArray(rawJson.saved_saved_media)) {
    for (const entry of rawJson.saved_saved_media) {
      const sm = entry.string_map_data || {};
      const url = sm.URL?.value || sm.URL?.href || sm.Link?.value || entry.url || entry.href;
      const title = entry.title || undefined;
      const author = entry.title || sm["Account name"]?.value;
      const savedOn = sm["Saved on"]?.timestamp || sm["Saved on"]?.value;
      registerItem(url, entry.caption || "", title, author, savedOn);
    }
  }

  return items;
}

export interface DistilledReelCard {
  url: string;
  title: string;
  category: "insight" | "strategy" | "tool" | "win" | "gotcha";
  quadrant: "Focus" | "Facts" | "Funds" | "Feedback";
  tags: string[];
  summary: string;
  actionableTakeaway: string;
  author?: string;
}

/**
 * Fallback metadata-based card builder used when Gemini API is unconfigured or throttled.
 */
export function buildFallbackReelCard(item: ParsedReelItem): DistilledReelCard {
  const snippet = (item.caption || item.title || "").replace(/\s+/g, " ").trim();
  const baseTitle = item.title
    ? item.title.slice(0, 72)
    : snippet
      ? snippet.slice(0, 68) + (snippet.length > 68 ? "…" : "")
      : item.author
        ? `Saved Reel by @${item.author}`
        : `Saved Reel (${item.url.split("/").filter(Boolean).pop() || "ig"})`;

  const hashTags = Array.from(
    new Set(
      (snippet.match(/#([a-zA-Z0-9_]{2,28})/g) || [])
        .map((t) => t.slice(1).toLowerCase())
        .slice(0, 5)
    )
  );
  const lower = snippet.toLowerCase();
  const quadrant: DistilledReelCard["quadrant"] =
    /(money|fund|invest|income|revenue|startup|business|pricing)/.test(lower)
      ? "Funds"
      : /(feedback|review|retro|habit|coach|reflect|journal)/.test(lower)
        ? "Feedback"
        : /(focus|deep work|attention|flow|timer|distract)/.test(lower)
          ? "Focus"
          : "Facts";

  return {
    url: item.url,
    title: baseTitle,
    category: "insight",
    quadrant,
    tags: hashTags.length ? hashTags : ["instagram", "saved-reel"],
    summary: snippet ? snippet.slice(0, 400) : `Imported Instagram saved item from ${item.author ? "@" + item.author : "export"}.`,
    actionableTakeaway: snippet ? snippet.slice(0, 180) : "Review saved reel and distill key takeaway.",
    author: item.author,
  };
}
