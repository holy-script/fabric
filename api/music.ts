import type { IncomingMessage, ServerResponse } from "http";
import { syncHandler, musicApiHandler } from "../src/handlers/music.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || "", "http://localhost");
  if (url.pathname.includes("/sync") || url.searchParams.get("action") === "sync") {
    return syncHandler(req, res);
  }
  return musicApiHandler(req, res);
}
