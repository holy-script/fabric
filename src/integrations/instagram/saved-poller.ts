import fs from "fs";
import path from "path";
import {
  getInstagramSettings,
  setInstagramSettings,
  hasKnowledgeItemBySourceUrl,
} from "../../db/firestore.js";

export interface SavedReelItem {
  id: string;
  code: string;
  url: string;
  caption: string;
  title: string;
  author: string;
  timestamp: number;
  savedAt: Date;
  isVideo?: boolean;
  thumbnailUrl?: string;
  rawItem?: any;
}

export interface InstagramSessionData {
  sessionId: string;
  dsUserId?: string;
  csrfToken?: string;
  rawCookieHeader?: string;
}

export interface InstagramCookieSafetyResult {
  safe: boolean;
  missing: string[];
  warning?: string;
}

export interface InstagramPauseStatus {
  paused: boolean;
  pausedUntil?: string | null;
  pausedReason?: string | null;
}

export interface FetchSavedReelsOptions {
  maxPages?: number;
  enableGraphqlFallback?: boolean;
  jitterMaxMs?: number;
  fetcher?: typeof fetch;
  onChallenge?: (reason: string, pausedUntil: string) => Promise<void>;
  skipPauseCheck?: boolean;
}

const DEFAULT_PAUSE_HOURS = 72;
const PRESERVED_COOKIE_KEYS = new Set([
  "sessionid",
  "ds_user_id",
  "csrftoken",
  "mid",
  "ig_did",
  "rur",
  "datr",
]);

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const INSTAGRAM_APP_ID = "936619743392459"; // Standard Instagram web client app ID

const CHECKPOINT_FILE = path.resolve(process.cwd(), ".reels_import_checkpoint.json");
const VAULT_TRACKER_FILE = path.resolve(process.cwd(), ".telegram_vault_tracker.json");

/**
 * Parses a cookie string or extracts components from raw session inputs.
 * Preserves full browser cookies (sessionid, ds_user_id, csrftoken, mid, ig_did, rur, datr) verbatim.
 */
export function parseCookieString(raw: string): InstagramSessionData {
  const trimmed = raw.trim();

  let sessionId = "";
  let dsUserId: string | undefined;
  let csrfToken: string | undefined;
  const preservedPairs: string[] = [];

  if (trimmed.includes(";") || trimmed.includes("=")) {
    const parts = trimmed.split(";");
    for (const part of parts) {
      const eqIdx = part.indexOf("=");
      if (eqIdx === -1) continue;
      const rawKey = part.slice(0, eqIdx).trim();
      const key = rawKey.toLowerCase();
      const val = part.slice(eqIdx + 1).trim();
      if (!val) continue;
      if (key === "sessionid") sessionId = val;
      else if (key === "ds_user_id") dsUserId = val;
      else if (key === "csrftoken") csrfToken = val;
      if (PRESERVED_COOKIE_KEYS.has(key)) {
        preservedPairs.push(`${rawKey}=${val}`);
      }
    }
  } else {
    sessionId = trimmed;
  }

  // Derive ds_user_id from session ID prefix if not explicitly present
  // e.g. "6789012345%3AXyZ..." or "6789012345:XyZ..."
  if (!dsUserId && sessionId) {
    const match = sessionId.match(/^(\d+)(?:%3A|:)/);
    if (match && match[1]) {
      dsUserId = match[1];
    }
  }

  const rawCookieHeader =
    preservedPairs.length > 0 ? preservedPairs.join("; ") + ";" : undefined;

  return { sessionId, dsUserId, csrfToken, rawCookieHeader };
}

/**
 * Validates that an Instagram session has genuine browser cookies required for safe polling.
 * Refuses synthetic/missing csrftoken or ds_user_id tokens.
 */
export function validateInstagramCookieSafety(
  session: InstagramSessionData | null | undefined
): InstagramCookieSafetyResult {
  if (!session || !session.sessionId?.trim()) {
    return {
      safe: false,
      missing: ["sessionid", "ds_user_id", "csrftoken"],
      warning: "Missing Instagram sessionid cookie.",
    };
  }
  const missing: string[] = [];
  if (!session.dsUserId?.trim()) missing.push("ds_user_id");
  if (!session.csrfToken?.trim() || session.csrfToken.trim() === "ig_csrf_token") {
    missing.push("csrftoken");
  }
  if (missing.length > 0) {
    return {
      safe: false,
      missing,
      warning: `Unsafe Instagram cookie for automated polling: missing real ${missing.join(
        ", "
      )}. Paste the full browser Cookie header via /syncig session <cookie_header>.`,
    };
  }
  return { safe: true, missing: [] };
}

/**
 * Constructs realistic Cookie header for Instagram Web API requests.
 * Never injects a hardcoded fake csrftoken fallback.
 */
export function buildCookieHeader(
  sessionId: string,
  dsUserId?: string,
  csrfToken?: string
): string {
  const trimmed = sessionId.trim();
  const parsed = parseCookieString(trimmed);

  // If caller pasted a full browser cookie string containing sessionid, preserve it verbatim
  if (trimmed.includes(";") && trimmed.toLowerCase().includes("sessionid=")) {
    return parsed.rawCookieHeader || trimmed;
  }

  const finalSessionId = parsed.sessionId || trimmed;
  const finalUserId = dsUserId || parsed.dsUserId || "";
  const finalCsrf = csrfToken || parsed.csrfToken || "";

  let header = `sessionid=${finalSessionId};`;
  if (finalUserId) {
    header += ` ds_user_id=${finalUserId};`;
  }
  if (finalCsrf && finalCsrf !== "ig_csrf_token") {
    header += ` csrftoken=${finalCsrf};`;
  }
  return header;
}

/**
 * Checks whether the Instagram cookie poller circuit-breaker is currently paused.
 */
export async function getInstagramPauseStatus(
  now = new Date()
): Promise<InstagramPauseStatus> {
  try {
    const settings = await getInstagramSettings();
    if (!settings?.pausedUntil) {
      return { paused: false, pausedUntil: null, pausedReason: null };
    }
    const untilMs = Date.parse(settings.pausedUntil);
    if (Number.isFinite(untilMs) && untilMs > now.getTime()) {
      return {
        paused: true,
        pausedUntil: settings.pausedUntil,
        pausedReason: settings.pausedReason || "challenge_detected",
      };
    }
    return { paused: false, pausedUntil: null, pausedReason: null };
  } catch {
    return { paused: false, pausedUntil: null, pausedReason: null };
  }
}

/**
 * Trips the 72h circuit-breaker pause in Firestore settings/instagram.
 */
export async function tripInstagramCircuitBreaker(
  reason: string,
  hours = DEFAULT_PAUSE_HOURS,
  now = new Date()
): Promise<string> {
  const pausedUntil = new Date(now.getTime() + hours * 3_600_000).toISOString();
  await setInstagramSettings({
    pausedUntil,
    pausedReason: reason,
  }).catch(() => {});
  return pausedUntil;
}

/**
 * Clears the Instagram poller circuit-breaker pause so automated polling can resume.
 */
export async function resumeInstagramPoller(): Promise<void> {
  await setInstagramSettings({
    pausedUntil: null,
    pausedReason: null,
  });
}

/**
 * Retrieves the Instagram session ID from environment or Firestore.
 */
export async function getStoredInstagramSession(): Promise<InstagramSessionData | null> {
  // 1. Check environment variable
  if (process.env.INSTAGRAM_SESSION_ID) {
    const parsed = parseCookieString(process.env.INSTAGRAM_SESSION_ID);
    if (parsed.sessionId) {
      return parsed;
    }
  }

  // 2. Check Firestore settings/instagram
  try {
    const settings = await getInstagramSettings();
    if (settings?.sessionId) {
      const parsed = parseCookieString(settings.rawCookieHeader || settings.sessionId);
      return {
        sessionId: parsed.sessionId || settings.sessionId,
        dsUserId: settings.dsUserId || parsed.dsUserId,
        csrfToken: settings.csrfToken || parsed.csrfToken,
        rawCookieHeader: settings.rawCookieHeader || parsed.rawCookieHeader,
      };
    }
  } catch (err) {
    console.warn("⚠️ Could not read Instagram settings from Firestore:", err);
  }

  return null;
}

/**
 * Saves Instagram session credentials to Firestore settings/instagram.
 */
export async function saveStoredInstagramSession(
  rawSessionInput: string,
  username?: string
): Promise<InstagramSessionData> {
  const parsed = parseCookieString(rawSessionInput);
  if (!parsed.sessionId) {
    throw new Error("Invalid session string: no sessionid found.");
  }

  await setInstagramSettings({
    sessionId: parsed.sessionId,
    dsUserId: parsed.dsUserId,
    csrfToken: parsed.csrfToken,
    ...(parsed.rawCookieHeader ? { rawCookieHeader: parsed.rawCookieHeader } : {}),
    ...(username ? { username } : {}),
  });

  return parsed;
}

/**
 * Parses raw Instagram API item into standard SavedReelItem.
 */
export function parseInstagramItem(item: any): SavedReelItem | null {
  if (!item || typeof item !== "object") return null;

  // Instagram items can be nested under .media or .node (GraphQL) or direct
  const media = item.media || item.node || item;
  const code = media.code || media.shortcode;
  if (!code || typeof code !== "string") return null;

  const url = `https://www.instagram.com/reel/${code}/`;

  // Caption extraction
  let caption = "";
  if (typeof media.caption === "string") {
    caption = media.caption;
  } else if (media.caption?.text && typeof media.caption.text === "string") {
    caption = media.caption.text;
  } else if (media.edge_media_to_caption?.edges?.[0]?.node?.text) {
    caption = media.edge_media_to_caption.edges[0].node.text;
  }

  // Author extraction
  let author = "instagram_creator";
  if (media.user?.username) {
    author = media.user.username;
  } else if (media.owner?.username) {
    author = media.owner.username;
  }

  // Title extraction: first line of caption or derived
  let title = "";
  if (caption) {
    const lines = caption.split("\n").map((l: string) => l.trim()).filter(Boolean);
    if (lines.length > 0) {
      const firstLine = lines[0].replace(/[#@][\w.-]+/g, "").trim();
      title = firstLine.length > 80 ? firstLine.slice(0, 77) + "..." : firstLine;
    }
  }
  if (!title) {
    title = `Reel by @${author} (${code})`;
  }

  // Timestamp
  const timestamp =
    media.taken_at ||
    media.taken_at_timestamp ||
    media.device_timestamp ||
    Math.floor(Date.now() / 1000);
  const savedAt = new Date(timestamp * 1000);

  // Thumbnail
  const thumbnailUrl =
    media.image_versions2?.candidates?.[0]?.url ||
    media.display_url ||
    media.thumbnail_src;

  const isVideo =
    media.media_type === 2 ||
    media.is_video === true ||
    media.product_type === "clips" ||
    Boolean(media.video_versions && media.video_versions.length > 0);

  return {
    id: String(media.id || code),
    code,
    url,
    caption: caption.trim(),
    title: title.trim(),
    author: author.trim(),
    timestamp,
    savedAt,
    isVideo,
    thumbnailUrl,
    rawItem: media,
  };
}

/**
 * Fetches saved reels/posts from Instagram Web API with ban-safe guards:
 * - Refuses synthetic/incomplete cookies lacking real csrftoken or ds_user_id
 * - Enforces single-request cap by default (maxPages = 1, enableGraphqlFallback = false)
 * - Adds small random jitter in production
 * - Trips 72h circuit-breaker pause on 302/401/403/429/checkpoint/login responses
 */
export async function fetchNewSavedReels(
  sessionId: string,
  maxItems = 20,
  options: FetchSavedReelsOptions = {}
): Promise<SavedReelItem[]> {
  const parsed = parseCookieString(sessionId);
  const safety = validateInstagramCookieSafety(parsed);
  if (!safety.safe) {
    throw new Error(safety.warning || "Unsafe Instagram cookie configuration.");
  }

  if (!options.skipPauseCheck) {
    const pauseStatus = await getInstagramPauseStatus();
    if (pauseStatus.paused) {
      throw new Error(
        `challenge_detected: Instagram poller is paused until ${pauseStatus.pausedUntil} (${pauseStatus.pausedReason}). Run /syncig resume after refreshing cookies.`
      );
    }
  }

  const maxPages = Math.max(1, options.maxPages ?? 1);
  const enableGraphqlFallback = options.enableGraphqlFallback ?? false;
  const jitterMaxMs =
    options.jitterMaxMs ?? (process.env.NODE_ENV === "test" ? 0 : 4000);
  const fetcher = options.fetcher ?? globalThis.fetch;

  if (jitterMaxMs > 0) {
    const delayMs = Math.floor(Math.random() * jitterMaxMs);
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  const cookieHeader = buildCookieHeader(
    parsed.rawCookieHeader || sessionId,
    parsed.dsUserId,
    parsed.csrfToken
  );

  const headers: Record<string, string> = {
    "User-Agent": BROWSER_USER_AGENT,
    "X-IG-App-ID": INSTAGRAM_APP_ID,
    "X-CSRFToken": parsed.csrfToken!,
    "X-Requested-With": "XMLHttpRequest",
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.instagram.com/",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "Cookie": cookieHeader,
  };

  const results: SavedReelItem[] = [];
  const seenCodes = new Set<string>();
  let nextMaxId: string | undefined;
  let hasMore = true;
  let pagesFetched = 0;

  const tripAndThrow = async (reason: string): Promise<never> => {
    const pausedUntil = options.onChallenge
      ? new Date(Date.now() + DEFAULT_PAUSE_HOURS * 3_600_000).toISOString()
      : await tripInstagramCircuitBreaker(reason);
    if (options.onChallenge) {
      await options.onChallenge(reason, pausedUntil);
    }
    throw new Error(
      `challenge_detected: ${reason}. Poller paused for 72h until ${pausedUntil}. Refresh cookies and run /syncig resume.`
    );
  };

  while (results.length < maxItems && hasMore && pagesFetched < maxPages) {
    const url = new URL("https://www.instagram.com/api/v1/feed/saved/posts/");
    if (nextMaxId) {
      url.searchParams.set("max_id", nextMaxId);
    }

    pagesFetched += 1;
    let response: Response;
    try {
      response = await fetcher(url.toString(), {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
      });
    } catch (err: any) {
      console.warn("Primary Instagram saved endpoint error:", err.message);
      break;
    }

    if (
      response.status === 302 ||
      response.status === 401 ||
      response.status === 403 ||
      response.status === 429 ||
      response.redirected
    ) {
      await tripAndThrow(
        `Instagram returned HTTP ${response.status}${response.redirected ? " (redirected)" : ""}`
      );
    }

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      const text = await response.text();
      if (/login|checkpoint_required|login_required|challenge/i.test(text)) {
        await tripAndThrow("Instagram returned HTML login/checkpoint challenge");
      }
      throw new Error(
        `Instagram returned unexpected response format: ${contentType || "unknown"}`
      );
    }

    const data = (await response.json()) as any;
    if (
      data?.message === "checkpoint_required" ||
      data?.message === "login_required" ||
      data?.challenge
    ) {
      await tripAndThrow(`Instagram API challenge: ${data.message || "checkpoint"}`);
    }

    const rawItems: any[] = Array.isArray(data.items)
      ? data.items
      : Array.isArray(data.saved_items)
      ? data.saved_items
      : [];

    if (rawItems.length === 0) {
      break;
    }

    for (const raw of rawItems) {
      const parsedItem = parseInstagramItem(raw);
      if (parsedItem && !seenCodes.has(parsedItem.code)) {
        seenCodes.add(parsedItem.code);
        results.push(parsedItem);
        if (results.length >= maxItems) break;
      }
    }

    nextMaxId = data.next_max_id;
    hasMore = Boolean(data.more_available && nextMaxId);
  }

  // GraphQL fallback is disabled by default to enforce strict single-request daily cap
  if (results.length === 0 && enableGraphqlFallback) {
    try {
      const gqlResults = await fetchSavedPostsViaGraphQL(cookieHeader, maxItems);
      for (const item of gqlResults) {
        if (!seenCodes.has(item.code)) {
          seenCodes.add(item.code);
          results.push(item);
          if (results.length >= maxItems) break;
        }
      }
    } catch {
      // GraphQL fallback silent if already handled
    }
  }

  return results;
}

/**
 * GraphQL Query fallback for Instagram saved items.
 * Query hash: d6342801a8040d65a886b6a0753faeb4 (edge_saved_media)
 */
async function fetchSavedPostsViaGraphQL(
  cookieHeader: string,
  limit: number
): Promise<SavedReelItem[]> {
  const queryHash = "d6342801a8040d65a886b6a0753faeb4";
  const variables = JSON.stringify({ first: Math.min(limit, 50) });
  const url = `https://www.instagram.com/graphql/query/?query_hash=${queryHash}&variables=${encodeURIComponent(
    variables
  )}`;

  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      "X-IG-App-ID": INSTAGRAM_APP_ID,
      "Accept": "*/*",
      "Referer": "https://www.instagram.com/",
      "Cookie": cookieHeader,
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) return [];

  const data = (await res.json()) as any;
  const edges: any[] = data?.data?.user?.edge_saved_media?.edges || [];
  const items: SavedReelItem[] = [];

  for (const edge of edges) {
    const parsed = parseInstagramItem(edge.node);
    if (parsed) items.push(parsed);
  }

  return items;
}

/**
 * Verifies if an Instagram session ID is currently active and valid.
 */
export async function verifyInstagramSession(
  sessionId: string
): Promise<{ valid: boolean; username?: string; count?: number; error?: string }> {
  try {
    const items = await fetchNewSavedReels(sessionId, 2);
    return {
      valid: true,
      count: items.length,
      username: items[0]?.author,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: err.message || "Failed to verify session",
    };
  }
}

/**
 * Normalizes an Instagram Reel/Post URL into a canonical form:
 * strips query strings (?igsh=..., ?utm_source=...), converts /reels/ -> /reel/,
 * and ensures https://www.instagram.com/reel/<code>/ (or /p/<code>/).
 */
export function normalizeInstagramReelUrl(url: string): string {
  if (!url) return "";
  const trimmed = url.trim();
  const igMatch = trimmed.match(
    /https?:\/\/(?:www\.|m\.)?instagram\.com\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i
  );
  if (igMatch) {
    const kind = igMatch[1].toLowerCase() === "reels" ? "reel" : igMatch[1].toLowerCase();
    const code = igMatch[2];
    const canonicalKind = kind === "p" ? "p" : "reel";
    return `https://www.instagram.com/${canonicalKind}/${code}/`;
  }
  return trimmed.split("?")[0].split("#")[0].replace(/\/+$/, "") + "/";
}

/**
 * Checks if a given reel URL has already been processed in local checkpoints or trackers.
 */
export function isReelAlreadyIngestedLocally(url: string): boolean {
  if (!url) return false;
  const cleanUrl = normalizeInstagramReelUrl(url);

  // 1. Check .reels_import_checkpoint.json
  if (fs.existsSync(CHECKPOINT_FILE)) {
    try {
      const checkpoint = JSON.parse(fs.readFileSync(CHECKPOINT_FILE, "utf-8"));
      if (checkpoint?.processedUrls && checkpoint.processedUrls[cleanUrl]) {
        return true;
      }
    } catch {}
  }

  // 2. Check .telegram_vault_tracker.json
  if (fs.existsSync(VAULT_TRACKER_FILE)) {
    try {
      const tracker = JSON.parse(fs.readFileSync(VAULT_TRACKER_FILE, "utf-8"));
      if (tracker?.archivedUrls && tracker.archivedUrls[cleanUrl]) {
        return true;
      }
    } catch {}
  }

  return false;
}

/**
 * Checks if a given Instagram reel URL has already been ingested locally OR in Firestore.
 * Uses local checkpoint/tracker as fast path, then queries Firestore so serverless runs never duplicate.
 */
export async function isReelAlreadyIngested(
  url: string,
  deps?: { hasRemote?: (canonicalUrl: string) => Promise<boolean> }
): Promise<boolean> {
  if (!url) return false;
  const cleanUrl = normalizeInstagramReelUrl(url);
  if (isReelAlreadyIngestedLocally(cleanUrl)) {
    return true;
  }
  try {
    const checker = deps?.hasRemote ?? hasKnowledgeItemBySourceUrl;
    return await checker(cleanUrl);
  } catch {
    return false;
  }
}
