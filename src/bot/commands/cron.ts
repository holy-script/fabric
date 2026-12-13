/**
 * Fabric OS — Telegram /cron & /remind Command Handler
 *
 * Subcommands:
 *   /cron                              List all scheduled cron jobs & reminders
 *   /cron list                         List all scheduled cron jobs & reminders
 *   /cron remind <time> | <message>    Create a one-shot reminder (e.g. +30m, today 18:30)
 *   /remind <time> <message>           Shorthand to create a one-shot reminder
 *   /cron add <cron_expr> | <message>  Create a recurring 5-field cron or macro (@daily)
 *   /cron pause <id_or_key>            Pause a cron job or reminder
 *   /cron resume <id_or_key>           Resume a paused cron job or reminder
 *   /cron delete <id_or_key>           Delete a cron job or reminder
 *   /cron run <id_or_key>              Trigger a job immediately on demand
 *   /cron help                         Show command syntax
 */

import type { Context } from "grammy";
import { InlineKeyboard } from "grammy";
import {
  listCronJobs,
  createCronJob,
  updateCronJob,
  snoozeCronJob,
  deleteCronJob,
  type CronJobRecord,
} from "../../db/crons.js";
import { formatLocalDateTime } from "../../services/crons/parser.js";
import { triggerCronJobNow } from "../../services/crons/scheduler.js";

async function replySafe(ctx: Context, text: string, keyboard?: InlineKeyboard): Promise<void> {
  try {
    await ctx.reply(text, { parse_mode: "Markdown", reply_markup: keyboard });
  } catch {
    await ctx.reply(text.replace(/[*_`\[\]()]/g, ""), { reply_markup: keyboard });
  }
}

async function scheduleOneShotReminder(
  ctx: Context,
  userId: string,
  timeSpec: string,
  message: string
): Promise<void> {
  const { job } = await createCronJob({
    userId,
    scheduleType: "once",
    runAt: timeSpec,
    jobType: "reminder",
    message,
  });

  await replySafe(
    ctx,
    `✅ *Reminder Scheduled!*\n\n` +
      `• *Title:* ${job.title}\n` +
      `• *Key:* \`${job.key}\`\n` +
      `• *Fires At:* ${formatLocalDateTime(job.nextRunAt, job.timezone)}`
  );
}

function formatCronHelp(): string {
  return (
    `⏰ *FABRIC CRON & REMINDER MANAGER*\n\n` +
    `*Commands:*\n` +
    `• \`/cron\` — List active crons & reminders\n` +
    `• \`/remind +30m Drink electrolytes\` — One-shot reminder\n` +
    `• \`/cron remind today 18:30 | Call mentor\` — Scheduled reminder\n` +
    `• \`/cron add 0 9 * * 1-5 | Standup prep\` — Recurring cron\n` +
    `• \`/cron every 45m | 09:00-21:30 | Hydrate & stretch\` — Windowed interval\n` +
    `• \`/cron snooze <key> +15m\` — Snooze a reminder\n` +
    `• \`/cron pause morning_briefing\` — Pause a schedule\n` +
    `• \`/cron resume morning_briefing\` — Resume a schedule\n` +
    `• \`/cron run morning_briefing\` — Trigger immediately\n` +
    `• \`/cron delete <key>\` — Delete a cron or reminder`
  );
}

export function buildCronListPayload(jobs: CronJobRecord[]): {
  text: string;
  keyboard?: InlineKeyboard;
} {
  if (jobs.length === 0) {
    return {
      text:
        `⏰ *No Cron Jobs or Reminders Configured*\n\n` +
        `Create one anytime with:\n` +
        `\`/remind +30m Stretch and hydrate\``,
    };
  }

  const lines = jobs.slice(0, 12).map((job, idx) => {
    const icon = job.enabled ? "🟢" : "⏸️";
    const sched =
      job.scheduleType === "once"
        ? `Once`
        : job.scheduleType === "interval"
        ? `\`${job.interval || `every ${job.intervalMinutes}m`}\``
        : `\`${job.schedule}\``;
    const nextStr = job.nextRunAt
      ? formatLocalDateTime(job.nextRunAt, job.timezone)
      : "Paused / Completed";
    return (
      `${idx + 1}. ${icon} *${job.title}* (\`${job.key}\`)\n` +
      `   • ${sched} • Type: \`${job.jobType}\` • Next: _${nextStr}_`
    );
  });

  const keyboard = new InlineKeyboard();
  for (const job of jobs.slice(0, 4)) {
    const toggleAction = `cron:t:${job.key}`;
    const runAction = `cron:r:${job.key}`;
    if (
      Buffer.byteLength(toggleAction, "utf8") <= 64 &&
      Buffer.byteLength(runAction, "utf8") <= 64
    ) {
      const toggleLabel = job.enabled ? `⏸️ ${job.key.slice(0, 16)}` : `▶️ ${job.key.slice(0, 16)}`;
      keyboard.text(toggleLabel, toggleAction).text(`⚡ Run`, runAction).row();
    }
  }
  keyboard.text("🔄 Refresh", "cron:list");

  return {
    text:
      `⏰ *FABRIC SCHEDULED CRONS & REMINDERS (${jobs.length})*\n\n` +
      lines.join("\n\n") +
      `\n\n_Tip: Manage via MCP (\`fabric_cron_read\` / \`fabric_cron_write\`) or \`/cron help\`._`,
    keyboard,
  };
}

function splitTimeAndMessage(raw: string): { timeSpec: string; message: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes("|")) {
    const [left, ...rest] = trimmed.split("|");
    const timeSpec = left.trim();
    const message = rest.join("|").trim();
    if (timeSpec && message) return { timeSpec, message };
    return null;
  }

  const match = trimmed.match(
    /^(in\s+\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)|(?:today|tomorrow)\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\+?\d+(?:\.\d+)?(?:s|m|h|d)|\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)\s+(.+)$/i
  );
  if (match) {
    return { timeSpec: match[1].trim(), message: match[2].trim() };
  }

  return null;
}

export async function handleCronCommand(ctx: Context): Promise<void> {
  const userId = ctx.from?.id.toString();
  if (!userId) return;

  const fullText = (ctx.message?.text || "").trim();
  const isRemindAlias = /^\/remind\b/i.test(fullText);
  const argText = fullText.replace(/^\/(?:crons?|remind)\s*/i, "").trim();

  try {
    if (isRemindAlias) {
      if (!argText) {
        await ctx.reply(
          `⏰ *Create a Quick Reminder*\nUsage: \`/remind +30m Drink water\` or \`/remind today 18:30 | Review notes\``,
          { parse_mode: "Markdown" }
        );
        return;
      }

      const parsed = splitTimeAndMessage(argText);
      if (!parsed) {
        await ctx.reply(
          `❌ Could not parse reminder time and message.\nExample: \`/remind +30m Take a stretch break\` or \`/remind today 18:30 | Call mentor\``,
          { parse_mode: "Markdown" }
        );
        return;
      }

      await scheduleOneShotReminder(ctx, userId, parsed.timeSpec, parsed.message);
      return;
    }

    if (!argText || argText.toLowerCase() === "list") {
      const jobs = await listCronJobs({ limit: 20 });
      const { text, keyboard } = buildCronListPayload(jobs);
      await replySafe(ctx, text, keyboard);
      return;
    }

    const [subCmdRaw, ...restTokens] = argText.split(/\s+/);
    const subCmd = subCmdRaw.toLowerCase();
    const rest = restTokens.join(" ").trim();

    if (subCmd === "help") {
      await replySafe(ctx, formatCronHelp());
      return;
    }

    if (subCmd === "remind") {
      const parsed = splitTimeAndMessage(rest);
      if (!parsed) {
        await replySafe(
          ctx,
          `Usage: \`/cron remind <time> | <message>\`\nExample: \`/cron remind +45m | Review PR\``
        );
        return;
      }

      await scheduleOneShotReminder(ctx, userId, parsed.timeSpec, parsed.message);
      return;
    }

    if (subCmd === "add" || subCmd === "create") {
      const parts = rest.split("|").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) {
        await replySafe(
          ctx,
          `Usage: \`/cron add <cron_expr> | <message>\`\nExample: \`/cron add 0 9 * * 1-5 | Morning standup check\``
        );
        return;
      }

      const [schedule, titleOrMsg, maybeMsg] = parts;
      const title = maybeMsg ? titleOrMsg : undefined;
      const message = maybeMsg || titleOrMsg;

      const { job } = await createCronJob({
        userId,
        scheduleType: "cron",
        schedule,
        title,
        jobType: "reminder",
        message,
      });

      await replySafe(
        ctx,
        `✅ *Recurring Cron Created!*\n\n` +
          `• *Title:* ${job.title}\n` +
          `• *Key:* \`${job.key}\`\n` +
          `• *Schedule:* \`${job.schedule}\` (${job.timezone})\n` +
          `• *Next Run:* ${formatLocalDateTime(job.nextRunAt, job.timezone)}`
      );
      return;
    }

    if (subCmd === "every" || subCmd === "interval") {
      const parts = rest.split("|").map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) {
        await replySafe(
          ctx,
          `Usage: \`/cron every <interval> | [activeWindow |] <message>\`\nExample: \`/cron every 45m | 09:00-21:30 | Drink water and decompress spine\``
        );
        return;
      }

      const intervalExpr = parts[0];
      const hasWindow = parts.length >= 3 && /(?:-|to|–)/.test(parts[1]);
      const activeWindow = hasWindow ? parts[1] : undefined;
      const message = hasWindow ? parts.slice(2).join(" | ") : parts.slice(1).join(" | ");

      const { job } = await createCronJob({
        userId,
        scheduleType: "interval",
        interval: intervalExpr,
        activeWindow,
        jobType: "reminder",
        message,
      });

      await replySafe(
        ctx,
        `✅ *Interval Cron Created!*\n\n` +
          `• *Title:* ${job.title}\n` +
          `• *Key:* \`${job.key}\`\n` +
          `• *Interval:* \`${job.interval}\` (${job.timezone})\n` +
          `• *Next Run:* ${formatLocalDateTime(job.nextRunAt, job.timezone)}`
      );
      return;
    }

    if (subCmd === "snooze") {
      const [keyOrId, duration = "+15m"] = rest.split(/\s+/);
      if (!keyOrId) {
        await replySafe(ctx, `Usage: \`/cron snooze <key_or_id> [+15m]\``);
        return;
      }
      const snz = await snoozeCronJob(keyOrId, duration.startsWith("+") || /^\d/.test(duration) ? duration : `+${duration}`);
      await replySafe(
        ctx,
        `⏰ *Snoozed:* ${snz.job.title} (\`${snz.job.key}\`)\n• *Next Run:* ${formatLocalDateTime(snz.job.nextRunAt, snz.job.timezone)}`
      );
      return;
    }

    if (subCmd === "pause" || subCmd === "disable") {
      if (!rest) {
        await replySafe(ctx, `Usage: \`/cron pause <key_or_id>\``);
        return;
      }
      const job = await updateCronJob(rest, { enabled: false });
      await replySafe(ctx, `⏸️ Paused *${job.title}* (\`${job.key}\`).`);
      return;
    }

    if (subCmd === "resume" || subCmd === "enable") {
      if (!rest) {
        await replySafe(ctx, `Usage: \`/cron resume <key_or_id>\``);
        return;
      }
      const job = await updateCronJob(rest, { enabled: true });
      await replySafe(
        ctx,
        `▶️ Resumed *${job.title}* (\`${job.key}\`).\nNext run: ${formatLocalDateTime(job.nextRunAt, job.timezone)}`
      );
      return;
    }

    if (subCmd === "delete" || subCmd === "remove") {
      if (!rest) {
        await replySafe(ctx, `Usage: \`/cron delete <key_or_id>\``);
        return;
      }
      const del = await deleteCronJob(rest);
      if (!del.deleted) {
        await replySafe(ctx, `❌ Cron job \`${rest}\` not found.`);
        return;
      }
      await replySafe(ctx, `🗑️ Deleted *${del.job?.title || rest}* (\`${del.job?.key || rest}\`).`);
      return;
    }

    if (subCmd === "run" || subCmd === "trigger") {
      if (!rest) {
        await ctx.reply(`Usage: \`/cron run <key_or_id>\``, { parse_mode: "Markdown" });
        return;
      }
      const result = await triggerCronJobNow(rest, { bot: { api: ctx.api } });
      if (result.status === "error") {
        await replySafe(ctx, `❌ Execution error for \`${rest}\`: ${result.error}`);
        return;
      }
      await replySafe(
        ctx,
        `⚡ Triggered *${result.title}* (\`${result.key}\`) via ${result.deliveredChannels.join(", ") || "local"}.`
      );
      return;
    }

    await ctx.reply(formatCronHelp(), { parse_mode: "Markdown" });
  } catch (err: any) {
    await ctx.reply(`❌ Cron error: ${err?.message || String(err)}`);
  }
}
