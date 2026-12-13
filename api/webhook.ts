import type { IncomingMessage, ServerResponse } from "http";
import { createBot } from "../src/bot/index.js";
import { webhookCallback } from "grammy";
import smsWebhookHandler from "../src/handlers/sms.js";
import a2aHandler from "../src/handlers/a2a.js";
import { healthHandler, githubHandler } from "../src/handlers/webhooks.js";
import {
  sentinelCronHandler,
  briefingCronHandler,
  dispatchCronHandler,
  cronsApiHandler,
} from "../src/handlers/cron.js";

const bot = createBot();
const handleUpdate = webhookCallback(bot, "http");

export default async function handler(
  req: IncomingMessage & { method?: string; url?: string; headers: Record<string, string | string[] | undefined> },
  res: ServerResponse
) {
  const rawUrl = req.url || "";
  const url = new URL(rawUrl, "http://localhost");

  // Ingress routing: check /crons management CRUD BEFORE /cron runner
  if (/\/crons(\/|$)/.test(url.pathname) || url.searchParams.get("type") === "crons") {
    return cronsApiHandler(req, res);
  }

  if (url.pathname.includes("/cron") || url.searchParams.get("type") === "cron") {
    const job =
      url.searchParams.get("job") ||
      (url.pathname.includes("briefing")
        ? "briefing"
        : url.pathname.includes("dispatch")
        ? "dispatch"
        : "sentinel");
    if (job === "briefing") {
      return briefingCronHandler(req, res);
    }
    if (job === "dispatch" || job === "tick") {
      return dispatchCronHandler(req, res);
    }
    return sentinelCronHandler(req, res);
  }

  if (url.pathname.includes("/sms") || url.searchParams.get("type") === "sms") {
    return smsWebhookHandler(req, res);
  }

  if (url.pathname.includes("/health") || url.searchParams.get("type") === "health") {
    return healthHandler(req as any, res);
  }

  if (url.pathname.includes("/github") || url.searchParams.get("type") === "github" || req.headers["x-github-event"]) {
    return githubHandler(req as any, res);
  }

  if (url.pathname.includes("/a2a") || url.searchParams.get("type") === "a2a") {
    return a2aHandler(req, res);
  }

  if (req.method === "GET") {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        status: "ok",
        platform: "The Fabric: 4F Meta-OS",
        service: "Telegram Webhook Cloud Ingress",
        timestamp: new Date().toISOString(),
      })
    );
    return;
  }

  return handleUpdate(req, res);
}
