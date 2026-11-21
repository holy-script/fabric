import type { IncomingMessage, ServerResponse } from "http";
import { db, getRecentTrades, getUserState } from "../db/firestore.js";
import { evaluateAristotleMean, renderMeanBar } from "../ai/gemini.js";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { config } from "../config/env.js";
import { Bot } from "grammy";
import { exportSentinelReconToNotion, isNotionConfigured } from "../notion/exporter.js";
import { generateMorningBriefing } from "../bot/commands/briefing.js";

const genAI = new GoogleGenerativeAI(config.geminiApiKey);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
const bot = new Bot(config.telegramToken);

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

export async function sentinelCronHandler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse
) {
  try {
    const userDocs = await db.collection("userState").get();
    const results = [];

    for (const doc of userDocs.docs) {
      const userId = doc.id;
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
        const response = await model.generateContent([
          { text: SENTINEL_AUDIT_PROMPT },
          { text: contextText },
        ]);
        reconReport = response.response.text();
      } catch (geminiErr) {
        console.error("Gemini Recon Audit Failed:", geminiErr);
        reconReport = `🛡️ *SENTINEL WEEKLY RECON*

Unable to generate full AI audit. Logged ${weeklyTrades.length} trades with ${weeklyFocus}h focus.`;
      }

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

    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(JSON.stringify({ status: "ok", results }));
  } catch (error: any) {
    console.error("Sentinel cron error:", error);
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 500;
    res.end(JSON.stringify({ error: error.message }));
  }
}

export async function briefingCronHandler(
  req: IncomingMessage & { method?: string },
  res: ServerResponse
) {
  try {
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

    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(JSON.stringify({ status: "ok", processedUsers: results.length, details: results }));
  } catch (error: any) {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 500;
    res.end(JSON.stringify({ error: error.message }));
  }
}
