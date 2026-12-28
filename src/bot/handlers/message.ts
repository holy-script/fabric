import type { Context } from "grammy";
import { InlineKeyboard, InputFile } from "grammy";
import fs from "fs";
import path from "path";
import { getActiveSession, createTrade, setVaultChannelId, getUserState, userStatesCollection } from "../../db/firestore.js";
import { parseTradeWithGemini } from "../../ai/gemini.js";
import { generateSocraticChallenge } from "../../ai/challenger.js";
import { findMediaUrl } from "../../media/extractor.js";
import { handleMediaUrl } from "./media.js";
import { extractGoogleAiModeShare } from "../../services/sharegoogle.js";
import { processUserReflectionNote } from "../commands/reflect.js";
import { classifyMessageIntent, answerConversationalQuery } from "../../ai/conversation.js";
import { generateSpeechAudio } from "../../services/tts.js";
import { sendTwinNightShiftAction } from "../../services/cloud-bridge.js";
import {
  parseShorthandOrOverride,
  recordHumanSignal,
  setBusyUntil,
  appendDailyBetLog,
  generateCoPilotSwap,
  pickCoPilotWildcard,
} from "../../services/copilot.js";
import type { Trade } from "../../db/types.js";

const ENV_PATH = path.resolve(process.cwd(), ".env");
const pendingTwinCustomTasks = new Set<string>();

export async function setPendingTwinCustomTask(userId: string, pending: boolean): Promise<void> {
  if (pending) pendingTwinCustomTasks.add(userId);
  else pendingTwinCustomTasks.delete(userId);
  if (process.env.FABRIC_SKIP_FIRESTORE !== "1") {
    await userStatesCollection
      .doc(userId)
      .set({ pendingTwinCustomTask: pending }, { merge: true })
      .catch(() => {});
  }
}

export async function isPendingTwinCustomTask(userId: string): Promise<boolean> {
  if (pendingTwinCustomTasks.has(userId)) return true;
  if (process.env.FABRIC_SKIP_FIRESTORE === "1") return false;
  try {
    const state = await getUserState(userId);
    return Boolean(state?.pendingTwinCustomTask);
  } catch {
    return false;
  }
}

/**
 * Derives a compact, structured 4F Trade from a shorthand check-in (`B1 F1 J15...`).
 */
export function buildTradeFromCheckin(
  userId: string,
  summary: string,
  tokens: string[]
): Omit<Trade, "id"> {
  const lowerTokens = tokens.map((t) => t.toLowerCase());
  const blockCount = lowerTokens.filter((t) => /^b\d+/.test(t)).length || 0;
  const focusCount = lowerTokens.filter((t) => /^f\d+/.test(t)).length || 0;
  const estimatedHours = Math.max(
    0.25,
    Math.min(6, Math.round(((blockCount * 0.75 + focusCount * 0.5) || 0.5) * 100) / 100)
  );
  const safeTags = Array.from(
    new Set([
      "checkin",
      "daily-bet",
      ...lowerTokens.map((t) => t.replace(/[^a-z0-9_-]/g, "")).filter(Boolean).slice(0, 6),
    ])
  );
  return {
    userId,
    timestamp: new Date(),
    moduleName: "Daily Bets",
    tradeType: "builder",
    focusActualHours: estimatedHours,
    factsYield: `Check-in: ${summary.slice(0, 140)}`,
    fundsCost: 0,
    fundsYield: 0,
    energyDelta: 1,
    tags: safeTags,
    notes: summary,
  };
}

export async function handleNaturalMessage(ctx: Context) {
  const userId = ctx.from?.id.toString();
  const text = ctx.message?.text;
  if (!userId || !text) return;

  // Ignore commands
  if (text.startsWith("/")) return;

  // 1. Check if message was forwarded from a channel (Auto Vault Channel Connect)
  const forwardOrigin = (ctx.message as any)?.forward_origin;
  const forwardFromChat = (ctx.message as any)?.forward_from_chat;
  const channelChat = forwardFromChat || (forwardOrigin?.type === "channel" ? forwardOrigin.chat : null);

  if (channelChat && (channelChat.type === "channel" || channelChat.id < 0)) {
    const channelId = channelChat.id.toString();
    process.env.TELEGRAM_VAULT_CHANNEL_ID = channelId;

    await setVaultChannelId(channelId, userId);

    if (fs.existsSync(ENV_PATH)) {
      let content = fs.readFileSync(ENV_PATH, "utf-8");
      if (content.includes("TELEGRAM_VAULT_CHANNEL_ID=")) {
        content = content.replace(/TELEGRAM_VAULT_CHANNEL_ID=.*/, `TELEGRAM_VAULT_CHANNEL_ID=${channelId}`);
      } else {
        content += `\nTELEGRAM_VAULT_CHANNEL_ID=${channelId}\n`;
      }
      fs.writeFileSync(ENV_PATH, content, "utf-8");
    }

    await ctx.reply(
      `🎬 *Private Channel Vault Connected!*\n\n` +
        `Channel: *${channelChat.title || "Private Vault"}*\n` +
        `Channel ID: \`${channelId}\`\n\n` +
        `✅ Your video archive will now stream full \`.mp4\` videos directly into this channel!`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  // 2. Check if user is submitting a custom overnight Digital Twin task
  if (await isPendingTwinCustomTask(userId)) {
    await setPendingTwinCustomTask(userId, false);
    const title = text.trim().slice(0, 80);
    const res = await sendTwinNightShiftAction({
      action: "custom",
      customTitle: title,
      customGoal: text.trim(),
    });
    if (res.sent) {
      await ctx.reply(
        `🌙 *Custom Night-Shift Task Queued!*\n\n` +
          `*Task:* ${title}\n` +
          `_Your Digital Twin will prioritize this overnight and report back in the morning debrief._`,
        { parse_mode: "Markdown" }
      );
    } else {
      await ctx.reply(
        `⚠️ Could not reach Cloud Brain to queue custom task (${res.error ?? res.reason ?? "unconfigured"}).`
      );
    }
    return;
  }

  // 2b. Check if user is actively reflecting on a knowledge card
  const reflectionResult = await processUserReflectionNote(userId, text);
  if (reflectionResult) {
    const challenge = await generateSocraticChallenge(
      reflectionResult.title,
      text,
      reflectionResult.takeaway
    );

    const keyboard = new InlineKeyboard().text(
      "🎙️ Defend / Deepen Verdict",
      `defend:${reflectionResult.itemId}`
    );

    const replyContent =
      `🧠 *Personal Synthesis Attached!*\n\n` +
      `*Card:* ${reflectionResult.title}\n` +
      `*Your Conclusion:* "${text}"\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `⚔️ *Socratic Challenger:*\n` +
      `"${challenge.challenge}"\n\n` +
      `❓ *Stress-Test:*\n` +
      `"${challenge.provocativeQuestion}"`;

    try {
      await ctx.reply(replyContent, {
        parse_mode: "Markdown",
        reply_markup: keyboard,
      });
    } catch {
      await ctx.reply(replyContent.replace(/[*_`]/g, ""), {
        reply_markup: keyboard,
      });
    }
    return;
  }

  // 3. Check if message contains an Instagram Reel/Post or YouTube link
  const mediaDetection = findMediaUrl(text);
  if (mediaDetection) {
    return handleMediaUrl(ctx, mediaDetection.url);
  }

  // 3b. Check if message contains a Google AI Mode Shared Link (share.google/aimode/...)
  const aiModeMatch = text.match(/https?:\/\/share\.google\/aimode\/[a-zA-Z0-9_-]+/);
  if (aiModeMatch) {
    const shareUrl = aiModeMatch[0];
    const waitMsg = await ctx.reply("🌐 *Decoding Google AI Mode Blueprint...*", { parse_mode: "Markdown" });
    try {
      const decoded = await extractGoogleAiModeShare(shareUrl);
      if (decoded && decoded.sourceFilePath) {
        await ctx.api.deleteMessage(ctx.chat!.id, waitMsg.message_id).catch(() => {});
        await ctx.replyWithDocument(new InputFile(decoded.sourceFilePath, path.basename(decoded.sourceFilePath)), {
          caption:
            `🌐 *Google AI Mode Synthesis Extracted!*\n\n` +
            `🎯 *Prompt:* _"${decoded.prompt.slice(0, 100)}${decoded.prompt.length > 100 ? "..." : ""}"_\n\n` +
            `📦 The complete multi-phase plan, milestones, and audio overview prompt have been packaged into this Markdown source document for NotebookLM.\n\n` +
            `Tap below to import directly into Google NotebookLM:`,
          parse_mode: "Markdown",
          reply_markup: new InlineKeyboard().url("🎙️ Open Google NotebookLM", "https://notebooklm.google.com"),
        });
        return;
      }
    } catch (e) {
      console.warn("Failed to decode AI Mode share:", e);
    }
  }

  // 3c. Intercept shorthand check-ins (`B1 F1 J15...`, `log: ...`) & 1-word Co-Pilot overrides
  const copilotParsed = parseShorthandOrOverride(text);
  if (copilotParsed) {
    if (copilotParsed.kind === "checkin") {
      await recordHumanSignal(userId, "shorthand_checkin");
      const logRes = await appendDailyBetLog(copilotParsed.summary);
      let tradeSuffix = "";
      try {
        const trade = buildTradeFromCheckin(userId, copilotParsed.summary, copilotParsed.tokens);
        const tradeId = await createTrade(trade);
        tradeSuffix = `\n⚡ *4F Trade Logged:* \`#${tradeId.slice(-6)}\` (+${trade.focusActualHours}h Focus)`;
      } catch (tErr) {
        console.warn("Shorthand check-in trade write warning:", tErr);
        tradeSuffix = `\n⚠️ _Check-in saved to memory, but 4F trade write failed._`;
      }
      await ctx.reply(
        `📝 *Check-in Recorded* (\`ops/daily_bet_log_active\`, ${logRes.lineCount} active entries)\n` +
          `\`${copilotParsed.summary}\`${tradeSuffix}`,
        { parse_mode: "Markdown" }
      );
      return;
    }

    if (copilotParsed.kind === "busy") {
      const untilIso = await setBusyUntil(userId, copilotParsed.durationMinutes);
      await ctx.reply(
        `🤫 *Quiet Window Active (${copilotParsed.label})* — Non-urgent pings suppressed until \`${untilIso}\`.`,
        { parse_mode: "Markdown" }
      );
      return;
    }

    if (copilotParsed.kind === "override") {
      if (copilotParsed.action === "silence") {
        const untilIso = await setBusyUntil(userId, 120);
        await ctx.reply(
          `🤫 *Silence Override Active (2h)* — Non-urgent pings suppressed until \`${untilIso}\`.`,
          { parse_mode: "Markdown" }
        );
        return;
      }
      await recordHumanSignal(userId, `override:${copilotParsed.action}`);
      if (copilotParsed.action === "coast") {
        await appendDailyBetLog("Override: coast mode");
        await ctx.reply(
          `🌊 *Coast Mode Activated* — Minimum Viable Floor only. Protect sleep & hydration.`,
          { parse_mode: "Markdown" }
        );
        return;
      }
      if (copilotParsed.action === "pivot") {
        const swap = await generateCoPilotSwap(userId, "manual_pivot");
        await appendDailyBetLog("Override: pivot requested");
        await ctx.reply(swap, { parse_mode: "Markdown" });
        return;
      }
      if (copilotParsed.action === "wild") {
        const wildcard = await pickCoPilotWildcard();
        await appendDailyBetLog("Override: wild sidequest");
        await ctx.reply(wildcard, {
          parse_mode: "Markdown",
          link_preview_options: { is_disabled: true },
        });
        return;
      }
    }
  }

  // Check if there is an active session
  const session = await getActiveSession(userId);

  // 4. Intent Classification: Trade Logging vs Generic Conversation / Knowledge Query
  const intent = await classifyMessageIntent(text, Boolean(session));

  if (intent === "trade") {
    const statusMsg = await ctx.reply("🧠 *Parsing via Fabric telemetry...*", {
      parse_mode: "Markdown",
    });

    try {
      const parsed = await parseTradeWithGemini(userId, text, session || undefined);
      const tradeId = await createTrade(parsed);

      const energySign = parsed.energyDelta > 0 ? `+${parsed.energyDelta}` : `${parsed.energyDelta}`;

      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        `✅ *Trade Ingested* \`#${tradeId.slice(-6)}\`\n\n` +
          `📦 *Module:* ${parsed.moduleName} (${parsed.tradeType})\n` +
          `⏳ *Focus:* ${parsed.focusActualHours}h\n` +
          `💡 *Facts Yield:* ${parsed.factsYield}\n` +
          `💰 *Funds:* -$${parsed.fundsCost} / +$${parsed.fundsYield}\n` +
          `⚡ *Energy Delta:* ${energySign}\n` +
          `🏷️ ${parsed.tags.map((t) => `#${t}`).join(" ")}`,
        { parse_mode: "Markdown" }
      );
    } catch (error) {
      console.error("Natural message processing error:", error);
      const errMsg = error instanceof Error ? error.message : "unknown error";
      // Fallback to conversation if trade parsing fails, but never drop trade errors silently
      const turn = await answerConversationalQuery(userId, text);
      const warningPrefix = `⚠️ Couldn't log 4F trade automatically (${errMsg.slice(0, 120)}).\n\n`;
      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        warningPrefix + turn.text,
        { parse_mode: "Markdown" }
      ).catch(async () => {
        await ctx.api.editMessageText(
          ctx.chat!.id,
          statusMsg.message_id,
          (warningPrefix + turn.text).replace(/[*_`]/g, "")
        );
      });
    }
    return;
  }

  // 5. Generic Conversation Turn (Chat, Ideas, Knowledge Base Search, Live Web Grounding)
  const statusMsg = await ctx.reply("⚡ *Consulting Fabric Knowledge Base & Web...*", {
    parse_mode: "Markdown",
  });

  try {
    const [turn, userState] = await Promise.all([
      answerConversationalQuery(userId, text),
      getUserState(userId),
    ]);

    let responseMarkdown = turn.text;

    // Attach citations if relevant
    if (turn.citedNodes.length > 0) {
      const topReel = turn.citedNodes.find((n) => n.url);
      if (topReel && topReel.url) {
        responseMarkdown += `\n\n🎬 *Vault Reference:* [${topReel.title}](${topReel.url})`;
      }
    }

    try {
      await ctx.api.editMessageText(ctx.chat!.id, statusMsg.message_id, responseMarkdown, {
        parse_mode: "Markdown",
        link_preview_options: { is_disabled: true },
      });
    } catch {
      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        responseMarkdown.replace(/[*_`]/g, "")
      );
    }

    // Voice Response if Voice Mode is active
    if ((userState as any)?.voiceMode) {
      try {
        const audioPath = await generateSpeechAudio(
          turn.text.slice(0, 800),
          (userState as any)?.voiceName
        );
        await ctx.replyWithVoice(new InputFile(audioPath));
        if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
      } catch (vErr) {
        console.warn("Could not send voice response:", vErr);
      }
    }
  } catch (convErr) {
    console.error("Conversation processing error:", convErr);
    await ctx.api.editMessageText(
      ctx.chat!.id,
      statusMsg.message_id,
      `❌ Could not process conversation: ${convErr instanceof Error ? convErr.message : "Unknown error"}`
    );
  }
}

