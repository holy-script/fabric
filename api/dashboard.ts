import type { IncomingMessage, ServerResponse } from "http";
import {
  aggregateCockpitSnapshot,
  buildServiceWorkerScript,
  buildWebAppManifest,
  executeCockpitAction,
  getCockpitViewData,
  loadCockpitAsset,
} from "../src/web/cockpit-api.js";
import {
  authorizeCockpitRequest,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  consumeMagicAuthToken,
  createTelegramAuthChallenge,
  isPassphraseConfigured,
  mintCockpitSessionToken,
  pollTelegramAuthChallenge,
  verifyOperatorPassphrase,
  verifyTelegramWebAppInitData,
} from "../src/web/cockpit-auth.js";
import {
  renderMissionControlHtml,
  renderSignInHtml,
} from "../src/web/cockpit-ui.js";

function sendJson(
  res: ServerResponse,
  status: number,
  data: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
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

  // 1. Static Allowlisted Porcelain UI & PWA Assets
  const assetSlug = url.searchParams.get("asset");
  if (method === "GET" && assetSlug) {
    if (assetSlug === "manifest") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.end(buildWebAppManifest());
      return;
    }
    if (assetSlug === "sw") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Service-Worker-Allowed", "/");
      res.setHeader("Cache-Control", "no-cache");
      res.end(buildServiceWorkerScript());
      return;
    }
    const loaded = loadCockpitAsset(assetSlug);
    if (!loaded.ok || !loaded.bytes) {
      sendJson(res, 404, { ok: false, error: "Asset not found" });
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", loaded.contentType || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(loaded.bytes);
    return;
  }

  // 2. Auth Endpoints (?auth=...)
  const authAction = url.searchParams.get("auth");
  if (authAction) {
    if (authAction === "status" && method === "GET") {
      const sess = authorizeCockpitRequest(req.headers);
      sendJson(res, 200, {
        ok: true,
        authenticated: sess.authenticated,
        method: sess.method ?? null,
        expiresAt: sess.expiresAt ?? null,
        passphraseConfigured: isPassphraseConfigured(),
      });
      return;
    }

    if (authAction === "logout" && method === "POST") {
      sendJson(
        res,
        200,
        { ok: true, authenticated: false },
        { "Set-Cookie": buildClearSessionCookieHeader() }
      );
      return;
    }

    if (authAction === "telegram_request" && method === "POST") {
      const ch = await createTelegramAuthChallenge();
      sendJson(res, ch.ok ? 200 : 500, ch);
      return;
    }

    if (authAction === "telegram_poll" && method === "GET") {
      const challengeId = url.searchParams.get("challenge") || "";
      const challengeToken = url.searchParams.get("token") || "";
      const pollRes = await pollTelegramAuthChallenge(challengeId, challengeToken);
      if (pollRes.authenticated && pollRes.sessionToken) {
        sendJson(
          res,
          200,
          { ok: true, authenticated: true, status: "approved", expiresAt: pollRes.expiresAt },
          { "Set-Cookie": buildSessionCookieHeader(pollRes.sessionToken) }
        );
        return;
      }
      sendJson(res, pollRes.ok ? 200 : 400, {
        ok: pollRes.ok,
        authenticated: false,
        status: pollRes.status,
        error: pollRes.error,
      });
      return;
    }

    if (authAction === "magic" && method === "GET") {
      const token = url.searchParams.get("token") || "";
      const magicRes = await consumeMagicAuthToken(token);
      if (!magicRes.ok || !magicRes.sessionToken) {
        sendHtml(res, 401, renderSignInHtml());
        return;
      }
      res.statusCode = 302;
      res.setHeader("Set-Cookie", buildSessionCookieHeader(magicRes.sessionToken));
      res.setHeader("Location", "/dashboard");
      res.end();
      return;
    }

    if (authAction === "webapp" && method === "POST") {
      const body = await readJsonBody(req);
      const verified = verifyTelegramWebAppInitData(String(body.initData || ""));
      if (!verified.ok || !verified.userId) {
        sendJson(res, 401, { ok: false, authenticated: false, error: verified.error });
        return;
      }
      const { token, expiresAt } = mintCockpitSessionToken(verified.userId, "telegram_webapp");
      sendJson(
        res,
        200,
        { ok: true, authenticated: true, method: "telegram_webapp", expiresAt },
        { "Set-Cookie": buildSessionCookieHeader(token) }
      );
      return;
    }

    if (authAction === "passphrase" && method === "POST") {
      const body = await readJsonBody(req);
      const candidate = String(body.passphrase || "");
      if (!verifyOperatorPassphrase(candidate)) {
        sendJson(res, 401, { ok: false, authenticated: false, error: "Invalid passphrase" });
        return;
      }
      const { token, expiresAt } = mintCockpitSessionToken(
        process.env.TELEGRAM_USER_ID || "operator",
        "passphrase"
      );
      sendJson(
        res,
        200,
        { ok: true, authenticated: true, method: "passphrase", expiresAt },
        { "Set-Cookie": buildSessionCookieHeader(token) }
      );
      return;
    }

    sendJson(res, 400, { ok: false, error: `Unknown auth action: ${authAction}` });
    return;
  }

  // 3. Mutations (strictly gated by HttpOnly JWT cookie OR Bearer FABRIC_API_SECRET)
  if (method === "POST") {
    const auth = authorizeCockpitRequest(req.headers);
    if (!auth.authenticated) {
      sendJson(res, 401, {
        ok: false,
        error: "Unauthorized: sign in or provide valid FABRIC_API_SECRET Bearer token",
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

  // 4. Data Views (?view=...) & Legacy Snapshot (?format=json) — strictly auth-gated
  const view = url.searchParams.get("view");
  const format = url.searchParams.get("format");
  if (view || format === "json") {
    const auth = authorizeCockpitRequest(req.headers);
    if (!auth.authenticated) {
      sendJson(res, 401, {
        ok: false,
        error: "Unauthorized: sign in or provide valid FABRIC_API_SECRET Bearer token",
      });
      return;
    }

    if (view) {
      const params: Record<string, string> = {};
      url.searchParams.forEach((v, k) => {
        params[k] = v;
      });
      const result = await getCockpitViewData(view, params);
      sendJson(res, result.status, result.body);
      return;
    }

    const snapshot = await aggregateCockpitSnapshot();
    sendJson(res, 200, snapshot);
    return;
  }

  // 5. HTML Shell — Sign-In Lounge when unauthenticated, Full 6-Workspace Console when signed in
  const auth = authorizeCockpitRequest(req.headers);
  if (!auth.authenticated) {
    sendHtml(res, 200, renderSignInHtml());
    return;
  }
  sendHtml(res, 200, renderMissionControlHtml());
}
