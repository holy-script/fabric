import type { IncomingMessage, ServerResponse } from "http";
import { sentinelCronHandler, briefingCronHandler } from "../src/handlers/cron.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || "", "http://localhost");
  const job = url.searchParams.get("job") || (url.pathname.includes("briefing") ? "briefing" : "sentinel");

  if (job === "briefing") {
    return briefingCronHandler(req, res);
  }
  return sentinelCronHandler(req, res);
}
