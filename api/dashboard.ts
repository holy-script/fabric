import type { IncomingMessage, ServerResponse } from "http";
import {
  aggregateCockpitSnapshot,
  executeCockpitAction,
  isAuthorizedCockpitMutation,
} from "../src/web/cockpit-api.js";
import { renderMissionControlHtml } from "../src/web/cockpit-ui.js";

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const maybeBody = (req as unknown as { body?: unknown }).body;
  if (maybeBody && typeof maybeBody === "object") {
    return maybeBody as Record<string, unknown>;
  }
  if (typeof maybeBody === "string" && maybeBody.trim()) {
    try {
      return JSON.parse(maybeBody) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    if (typeof req.on !== "function") {
      resolve({});
      return;
    }
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const method = (req.method ?? "GET").toUpperCase();
  const host = (req.headers?.host as string) || "localhost:3000";
  const url = new URL(req.url ?? "/api/dashboard", `http://${host}`);

  if (method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, x-fabric-secret"
    );
    res.end();
    return;
  }

  if (method === "POST") {
    const authorized = isAuthorizedCockpitMutation(
      req.headers?.authorization,
      req.headers?.["x-fabric-secret"]
    );
    if (!authorized) {
      sendJson(res, 401, {
        ok: false,
        error: "Unauthorized: provide valid FABRIC_API_SECRET Bearer token",
      });
      return;
    }

    const action = url.searchParams.get("action") ?? "";
    const payload = await readJsonBody(req);
    const resolvedAction = action || String(payload.action ?? "");
    const result = await executeCockpitAction(resolvedAction, payload);
    sendJson(res, result.status, result.body);
    return;
  }

  const format = url.searchParams.get("format");
  if (format === "json") {
    const snapshot = await aggregateCockpitSnapshot();
    sendJson(res, 200, snapshot);
    return;
  }

  sendHtml(res, 200, renderMissionControlHtml());
}
