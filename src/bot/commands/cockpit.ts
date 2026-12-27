import type { Context } from "grammy";
import { InlineKeyboard } from "grammy";

export async function handleCockpit(ctx: Context): Promise<void> {
  const baseUrl = (
    process.env.FABRIC_VERCEL_URL || "https://fabric-one-sage.vercel.app"
  )
    .trim()
    .replace(/\/+$/, "");
  const cockpitUrl = `${baseUrl}/dashboard`;

  const keyboard = new InlineKeyboard().webApp(
    "🎛️ Open Mission Control",
    cockpitUrl
  );

  const message =
    `🎛️ *Fabric OS — Mission Control*\n\n` +
    `Launch the dual-brain cockpit right inside Telegram:\n` +
    `• *Quota Burn Gauges* — Gemini, Groq, OpenRouter & Mistral (80/20 cap)\n` +
    `• *Digital Twin Quest Board* — overnight artifacts, priority & run controls\n` +
    `• *HITL Approvals* — 1-tap approve/reject queue\n` +
    `• *PropertyGraph, Skills & QStash Schedules*`;

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: keyboard,
  });
}
