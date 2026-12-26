/**
 * Fabric OS — Interactive Co-Pilot Loop & Shorthand Signal Engine
 *
 * Bridges low-friction human signals (1-word overrides, shorthand check-ins,
 * Telegram inline callbacks, State Probes) with working memory and silence-decay guards.
 */

import admin from "firebase-admin";
import { InlineKeyboard } from "grammy";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { config } from "../config/env.js";
import { db, userStatesCollection } from "../db/firestore.js";
import {
  readMemoryRecords,
  writeMemoryRecord,
  type MemoryStoreOptions,
} from "../db/memory.js";
import { searchGraph } from "../graph/query.js";
import { listSongs } from "../music/store.js";
import { DEFAULT_SIDEQUESTS } from "../bot/commands/sidequest.js";
import { forwardHumanSignal } from "./cloud-bridge.js";

export type CopilotInputParse =
  | {
      kind: "override";
      action: "coast" | "pivot" | "wild" | "silence";
      raw: string;
    }
  | {
      kind: "busy";
      durationMinutes: number;
      label: string;
      raw: string;
    }
  | {
      kind: "checkin";
      tokens: string[];
      summary: string;
      raw: string;
    };

function shouldSkipFirestore(): boolean {
  return !db || process.env.FABRIC_SKIP_FIRESTORE === "1";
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
 * Records a human interaction signal on `userState/{userId}.lastHumanSignalAt`.
 */
export async function recordHumanSignal(
  userId: string,
  detail: string = "interaction"
): Promise<string> {
  const nowIso = new Date().toISOString();
  if (!shouldSkipFirestore()) {
    try {
      await withFastTimeout(
        userStatesCollection.doc(userId).set(
          {
            lastHumanSignalAt: nowIso,
            lastHumanSignalDetail: detail,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        1500
      );
    } catch {
      // Graceful non-blocking fallback if Firestore is offline
    }
  }
  forwardHumanSignal({ kind: "human_signal", detail }).catch(() => {});
  return nowIso;
}

/**
 * Sets a temporary busy/quiet window (`userState/{userId}.busyUntil`) and records a human signal.
 */
export async function setBusyUntil(
  userId: string,
  durationMinutes: number
): Promise<string> {
  const clampedMins = Math.max(1, Math.round(durationMinutes));
  const now = new Date();
  const untilIso = new Date(now.getTime() + clampedMins * 60_000).toISOString();
  const nowIso = now.toISOString();

  if (!shouldSkipFirestore()) {
    try {
      await withFastTimeout(
        userStatesCollection.doc(userId).set(
          {
            busyUntil: untilIso,
            lastHumanSignalAt: nowIso,
            lastHumanSignalDetail: `busy_${clampedMins}m`,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        1500
      );
    } catch {
      // Graceful non-blocking fallback
    }
  }
  forwardHumanSignal({
    kind: "busy",
    detail: `busy_${clampedMins}m`,
    busyMinutes: clampedMins,
  }).catch(() => {});
  return untilIso;
}

/**
 * Appends a timestamped 1-line check-in into `ops / daily_bet_log_active`
 * while maintaining a 7-day / ~40-line rolling window.
 */
export async function appendDailyBetLog(
  entry: string,
  options?: MemoryStoreOptions
): Promise<{ content: string; lineCount: number }> {
  const cleanEntry = entry.replace(/\s+/g, " ").trim();
  const now = new Date();
  const stamp = `${now.toISOString().slice(0, 10)} ${now.toISOString().slice(11, 16)}Z`;
  const newLine = `[${stamp}] ${cleanEntry}`;

  const existing = await readMemoryRecords(
    { domain: "ops", key: "daily_bet_log_active", limit: 1 },
    options
  );

  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const existingLines = (existing[0]?.content || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((line) => {
      const m = line.match(/^\[(\d{4}-\d{2}-\d{2})/);
      if (!m) return true;
      const lineMs = new Date(`${m[1]}T00:00:00Z`).getTime();
      return isNaN(lineMs) || lineMs >= sevenDaysAgoMs;
    });

  const combined = [...existingLines.slice(-39), newLine];
  const nextContent = combined.join("\n");

  await writeMemoryRecord(
    {
      domain: "ops",
      key: "daily_bet_log_active",
      title: "Active Daily Bet & Check-in Log",
      content: nextContent,
      type: "fact",
    },
    options
  );

  return {
    content: nextContent,
    lineCount: combined.length,
  };
}

/**
 * Parses 1-word co-pilot overrides (`coast`, `pivot`, `wild`, `silence`),
 * busy windows (`busy 2h`, `busy 30m`), and shorthand daily check-ins (`B1 F1 J15 G15 S0 ...` or `log: ...`).
 */
export function parseShorthandOrOverride(text: string): CopilotInputParse | null {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  // 1. 1-word overrides
  if (lower === "coast" || lower === "pivot" || lower === "wild" || lower === "silence") {
    return {
      kind: "override",
      action: lower,
      raw: trimmed,
    };
  }

  // 2. Busy window overrides: `busy 2h`, `busy 1h`, `busy 30m`, `busy`
  const busyMatch = trimmed.match(
    /^busy(?:\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes))?$/i
  );
  if (busyMatch) {
    const rawNum = busyMatch[1] ? parseFloat(busyMatch[1]) : 2;
    const unit = (busyMatch[2] || "h").toLowerCase();
    const minutes = unit.startsWith("h")
      ? Math.max(5, Math.round(rawNum * 60))
      : Math.max(5, Math.round(rawNum));
    const label = busyMatch[1] ? `${busyMatch[1]}${unit[0]}` : "2h";
    return {
      kind: "busy",
      durationMinutes: minutes,
      label,
      raw: trimmed,
    };
  }

  // 3. Explicit `log:` or `checkin:` prefix
  const prefixMatch = trimmed.match(/^(?:log|checkin)\s*:\s*(.+)$/i);
  if (prefixMatch && prefixMatch[1].trim()) {
    return {
      kind: "checkin",
      tokens: [],
      summary: prefixMatch[1].trim(),
      raw: trimmed,
    };
  }

  // 4. Shorthand uppercase letter+number tokens (e.g. `B1 F1 J15 G15 S0 — egg fried rice`)
  const tokenMatches = trimmed.match(/(?:^|\s)([A-Z]\d+(?:\.\d+)?)(?=\s|$|[—,-])/g);
  if (tokenMatches && tokenMatches.length >= 2) {
    const tokens = tokenMatches.map((t) => t.trim());
    return {
      kind: "checkin",
      tokens,
      summary: trimmed,
      raw: trimmed,
    };
  }

  return null;
}

/**
 * Builds the 3-second State Probe prompt and 4-button InlineKeyboard.
 */
export function buildStateProbePayload(): {
  text: string;
  keyboard: InlineKeyboard;
} {
  const keyboard = new InlineKeyboard()
    .text("⚡ Locked In", "probe:locked_in")
    .text("😮‍💨 Drained", "probe:drained")
    .row()
    .text("🌀 Drifting", "probe:drifting")
    .text("🛵 Offline", "probe:offline");

  const text =
    `🧭 *3-SECOND STATE PROBE*\n\n` +
    `Where is your nervous system right now?\n` +
    `• ⚡ *Locked In* — Mute pings 2h, protect flow\n` +
    `• 😮‍💨 *Drained* — Shift to Minimum Viable Floor\n` +
    `• 🌀 *Drifting* — 5m reset + Sonic Mind track\n` +
    `• 🛵 *Offline* — Quiet mode for 3h`;

  return { text, keyboard };
}

/**
 * Generates 1 fresh, low-friction 15-minute alternative action for `cp:swap` / `pivot`.
 */
export async function generateCoPilotSwap(
  userId: string,
  contextHint: string
): Promise<string> {
  try {
    const genAI = new GoogleGenerativeAI(config.geminiApiKey);
    const model = genAI.getGenerativeModel({ model: config.geminiModel });
    const prompt =
      `You are Fabric OS Co-Pilot for user ${userId}. The user wants to SWAP the current task (${contextHint}) ` +
      `for ONE concrete, low-friction 15-minute alternative that preserves momentum without burnout. ` +
      `Reply in <= 3 crisp lines in Telegram Markdown.`;
    const res = await withFastTimeout(model.generateContent(prompt), 3000);
    const text = res.response.text().trim();
    if (text) return text;
  } catch {
    // Deterministic fallback below
  }

  return (
    `🔀 *15-Minute Friction-Free Swap:*\n` +
    `• Pick ONE tiny tangible win: tidy a 15-line function, walk outside for 10m with water, or solve 1 easy PYQ.\n` +
    `• Stop at 15m or ride the momentum if it clicks.`
  );
}

/**
 * Pulls a playful sidequest or high-signal Knowledge Vault gem for `cp:wild` / `wild`.
 */
export async function pickCoPilotWildcard(): Promise<string> {
  const useSidequest = Math.random() < 0.5;
  if (!useSidequest) {
    try {
      const queries = ["creativity", "biomechanics", "systems", "synthesis", "flow"];
      const q = queries[Math.floor(Math.random() * queries.length)];
      const res = await searchGraph(q, 5);
      const node = res.nodes?.[Math.floor(Math.random() * Math.min(res.nodes.length, 5))];
      if (node) {
        const takeaway =
          (node.properties?.actionableTakeaway as string) ||
          node.description ||
          "Explore this cross-domain concept for 10 minutes.";
        const url =
          (node.properties?.telegramUrl as string) ||
          (node.properties?.notionUrl as string) ||
          (node.properties?.sourceUrl as string);
        return (
          `🎲 *Vault Wildcard:* *${node.label}*\n` +
          `💡 ${takeaway.slice(0, 260)}` +
          (url ? `\n🔗 [Open Reference](${url})` : "")
        );
      }
    } catch {
      // Fall through to sidequest
    }
  }

  const sq = DEFAULT_SIDEQUESTS[Math.floor(Math.random() * DEFAULT_SIDEQUESTS.length)];
  return (
    `🎲 *Wildcard Sidequest (${sq.durationMinutes}m, ${sq.energyYield} Energy):*\n` +
    `*${sq.title}*\n` +
    `${sq.description}`
  );
}

/**
 * Picks a quick Sonic Mind track for the `probe:drifting` 5-minute reset.
 */
export async function pickDriftingResetTrack(): Promise<{
  title: string;
  artist: string;
  url?: string;
}> {
  try {
    const songs = await listSongs();
    if (songs.length > 0) {
      const pick =
        songs.find((s) => (s.context?.sonicTexture?.energyLevel ?? 5) >= 4) || songs[0];
      return {
        title: pick.title,
        artist: pick.artist || "Sonic Mind",
        url: pick.url,
      };
    }
  } catch {
    // Fallback below
  }
  return {
    title: "Resonance",
    artist: "HOME",
    url: "https://www.youtube.com/watch?v=8GW6sLrK40k",
  };
}
