import type { Context } from "grammy";
import { InputFile } from "grammy";
import { db, getUserState } from "../../db/firestore.js";
import {
  generateSpokenBriefingAudio,
  type SupportedVoice,
} from "../../services/tts.js";
import { setCloudVoiceBriefings } from "../../services/cloud-bridge.js";

export async function handleVoiceCommand(ctx: Context) {
  const userId = ctx.from?.id.toString();
  if (!userId) return;

  const text = (ctx.message?.text?.replace(/^\/voice\s*/i, "") || "").trim().toLowerCase();
  const state = await getUserState(userId);
  const currentVoiceMode = (state as any).voiceMode || false;
  const currentVoiceBriefings = (state as any).voiceBriefings !== false; // default ON
  const currentVoiceName = (state as any).voiceName || "en-US-ChristopherNeural";

  if (!text) {
    await ctx.reply(
      `🎙️ *FABRIC VOICE-TO-VOICE ENGINE*\n\n` +
        `Conversational Replies: *${currentVoiceMode ? "ENABLED ✅" : "DISABLED ❌"}*\n` +
        `Daily & Twin Voice Briefings: *${currentVoiceBriefings ? "ENABLED ✅ (Cloud Deepgram Aura)" : "DISABLED ❌"}*\n` +
        `Fallback Voice: \`${currentVoiceName}\`\n\n` +
        `*Commands:*\n` +
        `• \`/voice on\` / \`/voice off\` — Toggle conversational voice replies\n` +
        `• \`/voice briefings on\` / \`/voice briefings off\` — Toggle scheduled & Digital Twin spoken briefings\n` +
        `• \`/voice test\` — Synthesize and send a live 10s spoken briefing now\n` +
        `• \`/voice christopher\` | \`guy\` | \`prabhat\` | \`jenny\` — Set fallback voice persona`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  if (text === "briefings on" || text === "briefing on") {
    await db.collection("userState").doc(userId).set({ voiceBriefings: true }, { merge: true });
    const cloudSync = await setCloudVoiceBriefings(true).catch(() => ({ sent: false }));
    await ctx.reply(
      `🔊 *Spoken Voice Briefings ENABLED*\n` +
        `Daily briefings & Digital Twin reports will include a spoken voice note` +
        `${cloudSync.sent ? " (synced to Cloud Brain)." : "."}`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  if (text === "briefings off" || text === "briefing off") {
    await db.collection("userState").doc(userId).set({ voiceBriefings: false }, { merge: true });
    const cloudSync = await setCloudVoiceBriefings(false).catch(() => ({ sent: false }));
    await ctx.reply(
      `🔇 *Spoken Voice Briefings DISABLED*\n` +
        `Scheduled briefings & Digital Twin reports will arrive as text cards only` +
        `${cloudSync.sent ? " (synced to Cloud Brain)." : "."}`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  if (text === "test") {
    const statusMsg = await ctx.reply("🎙️ _Synthesizing spoken voice test..._", {
      parse_mode: "Markdown",
    });
    try {
      const sample =
        "Fabric OS voice check complete. Your cloud spoken briefing pipeline is online, concise, and ready for dawn ignition and morning digital twin debriefs.";
      const result = await generateSpokenBriefingAudio(sample, {
        voice: currentVoiceName as SupportedVoice,
      });
      await ctx.replyWithVoice(new InputFile(result.buffer, result.filename), {
        caption: `🎙️ Test Briefing via \`${result.provider}\``,
        parse_mode: "Markdown",
      });
      await ctx.api.deleteMessage(ctx.chat!.id, statusMsg.message_id).catch(() => {});
    } catch (err: any) {
      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        `❌ Voice test failed: ${err?.message || String(err)}`
      );
    }
    return;
  }

  if (text === "on" || text === "enable") {
    await db.collection("userState").doc(userId).set({ voiceMode: true }, { merge: true });
    await ctx.reply(`🎙️ *Voice Mode Activated!*\n\nFabric will now speak back to you with natural neural speech.`, {
      parse_mode: "Markdown",
    });
    return;
  }

  if (text === "off" || text === "disable") {
    await db.collection("userState").doc(userId).set({ voiceMode: false }, { merge: true });
    await ctx.reply(`🔇 *Voice Mode Deactivated.*\nFabric will reply in text only.`, {
      parse_mode: "Markdown",
    });
    return;
  }

  let selectedVoice: SupportedVoice | null = null;
  if (text.includes("chris")) selectedVoice = "en-US-ChristopherNeural";
  else if (text.includes("guy")) selectedVoice = "en-US-GuyNeural";
  else if (text.includes("prabhat")) selectedVoice = "en-IN-PrabhatNeural";
  else if (text.includes("jenny")) selectedVoice = "en-US-JennyNeural";

  if (selectedVoice) {
    await db.collection("userState").doc(userId).set(
      { voiceMode: true, voiceName: selectedVoice },
      { merge: true }
    );
    await ctx.reply(
      `🎙️ *Voice Updated to \`${selectedVoice}\` & Enabled!*\nFabric will now use this persona for all spoken responses.`,
      { parse_mode: "Markdown" }
    );
    return;
  }

  await ctx.reply(
    `Usage: \`/voice on|off\`, \`/voice briefings on|off\`, \`/voice test\`, or \`/voice <christopher|guy|prabhat|jenny>\``
  );
}

