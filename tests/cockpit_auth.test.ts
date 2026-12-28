import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import crypto from "crypto";
import handler from "../api/dashboard.js";
import {
  authorizeCockpitRequest,
  buildSessionCookieHeader,
  consumeMagicAuthToken,
  createTelegramAuthChallenge,
  decideTelegramAuthChallenge,
  mintCockpitSessionToken,
  pollTelegramAuthChallenge,
  SESSION_COOKIE_NAME,
  verifyCockpitSessionToken,
  verifyOperatorPassphrase,
  verifyTelegramWebAppInitData,
} from "../src/web/cockpit-auth.js";

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = "";
  return {
    statusCode: 200,
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    },
    end: (data: any = "") => {
      body = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
    },
    getBody: () => body,
    getHeaders: () => headers,
  };
}

function signTestWebAppInitData(
  botToken: string,
  user: { id: number; first_name: string },
  authDateSec: number
): string {
  const params = new URLSearchParams({
    auth_date: String(authDateSec),
    query_id: "AAE_TEST",
    user: JSON.stringify(user),
  });
  const sorted = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secretKey).update(sorted).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

describe("Phase 4 — Fabric HQ Console Auth", () => {
  const savedEnv = {
    FABRIC_API_SECRET: process.env.FABRIC_API_SECRET,
    FABRIC_CONSOLE_PASSWORD: process.env.FABRIC_CONSOLE_PASSWORD,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_USER_ID: process.env.TELEGRAM_USER_ID,
    FABRIC_SKIP_FIRESTORE: process.env.FABRIC_SKIP_FIRESTORE,
  };

  beforeEach(() => {
    process.env.FABRIC_API_SECRET = "test-api-secret-999";
    process.env.FABRIC_CONSOLE_PASSWORD = "cozy-passphrase-123";
    process.env.TELEGRAM_BOT_TOKEN = "123456:TEST_BOT_TOKEN";
    process.env.TELEGRAM_USER_ID = "1131646846";
    process.env.FABRIC_SKIP_FIRESTORE = "1";
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  test("mints and verifies 30-day cockpit:operator JWT session cookie", () => {
    const { token, expiresAt } = mintCockpitSessionToken("1131646846", "passphrase");
    expect(token.split(".").length).toBe(3);
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());

    const verified = verifyCockpitSessionToken(token);
    expect(verified.authenticated).toBe(true);
    expect(verified.sub).toBe("1131646846");
    expect(verified.method).toBe("passphrase");

    const cookieHdr = buildSessionCookieHeader(token, { secure: true });
    expect(cookieHdr).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookieHdr).toContain("HttpOnly");
    expect(cookieHdr).toContain("Secure");
    expect(cookieHdr).toContain("SameSite=Lax");
    expect(cookieHdr).toContain("Max-Age=2592000");

    expect(authorizeCockpitRequest({ cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` }).authenticated).toBe(true);
    expect(authorizeCockpitRequest({ authorization: "Bearer test-api-secret-999" }).method).toBe("bearer");
    expect(authorizeCockpitRequest({ authorization: "Bearer wrong" }).authenticated).toBe(false);
  });

  test("verifies Telegram WebApp initData HMAC signature, freshness, and operator ID", () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const valid = signTestWebAppInitData(
      "123456:TEST_BOT_TOKEN",
      { id: 1131646846, first_name: "Palash" },
      nowSec
    );
    expect(verifyTelegramWebAppInitData(valid).ok).toBe(true);

    const wrongUser = signTestWebAppInitData(
      "123456:TEST_BOT_TOKEN",
      { id: 999999, first_name: "Intruder" },
      nowSec
    );
    expect(verifyTelegramWebAppInitData(wrongUser).ok).toBe(false);

    const expired = signTestWebAppInitData(
      "123456:TEST_BOT_TOKEN",
      { id: 1131646846, first_name: "Palash" },
      nowSec - 90000
    );
    expect(verifyTelegramWebAppInitData(expired).ok).toBe(false);
    expect(verifyTelegramWebAppInitData(valid + "x").ok).toBe(false);
  });

  test("runs full Telegram 1-Tap challenge lifecycle and magic link consumption", async () => {
    let sentMagicUrl = "";
    const ch = await createTelegramAuthChallenge({
      skipFirestore: true,
      publicBaseUrl: "https://fabric-hq.vercel.app",
      fetcher: (async (_u: any, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}"));
        sentMagicUrl = body.reply_markup.inline_keyboard[1][0].url;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    expect(ch.ok).toBe(true);
    expect(ch.telegramSent).toBe(true);
    expect(sentMagicUrl).toContain("https://fabric-hq.vercel.app/api/dashboard?auth=magic&token=");

    // Pending poll
    const p1 = await pollTelegramAuthChallenge(ch.challengeId!, ch.challengeToken!, { skipFirestore: true });
    expect(p1.authenticated).toBe(false);
    expect(p1.status).toBe("pending");

    // Unauthorized user cannot approve
    const denyWrong = await decideTelegramAuthChallenge(ch.challengeId!, "approved", "999", { skipFirestore: true });
    expect(denyWrong.ok).toBe(false);

    // Operator approves
    const appOk = await decideTelegramAuthChallenge(ch.challengeId!, "approved", "1131646846", { skipFirestore: true });
    expect(appOk.ok).toBe(true);

    // Poll consumes one-time challenge & mints cookie JWT
    const p2 = await pollTelegramAuthChallenge(ch.challengeId!, ch.challengeToken!, { skipFirestore: true });
    expect(p2.authenticated).toBe(true);
    expect(Boolean(p2.sessionToken)).toBe(true);

    // Replay rejected
    const p3 = await pollTelegramAuthChallenge(ch.challengeId!, ch.challengeToken!, { skipFirestore: true });
    expect(p3.authenticated).toBe(false);
    expect(p3.status).toBe("consumed");

    // Separate magic link flow
    let magicUrl2 = "";
    await createTelegramAuthChallenge({
      skipFirestore: true,
      fetcher: (async (_u: any, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}"));
        magicUrl2 = body.reply_markup.inline_keyboard[1][0].url;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    const magicToken = new URL(magicUrl2).searchParams.get("token")!;
    const m1 = await consumeMagicAuthToken(magicToken, { skipFirestore: true });
    expect(m1.ok).toBe(true);
    const m2 = await consumeMagicAuthToken(magicToken, { skipFirestore: true });
    expect(m2.ok).toBe(false);
  });

  test("gates unauthenticated reads/writes with 401 and renders zero-data Sign-In Lounge", async () => {
    expect(verifyOperatorPassphrase("cozy-passphrase-123")).toBe(true);
    expect(verifyOperatorPassphrase("nope")).toBe(false);

    // Unauthenticated HTML -> Sign-In Lounge (no personal workspace data)
    const htmlRes = createMockRes();
    await handler({ method: "GET", url: "/api/dashboard", headers: { host: "fabric-hq.vercel.app" } } as any, htmlRes as any);
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.getBody()).toContain("Fabric HQ — Sign-In Lounge");
    expect(htmlRes.getBody()).not.toContain('id="ws-overview"');

    // Unauthenticated JSON -> 401
    const jsonRes = createMockRes();
    await handler({ method: "GET", url: "/api/dashboard?format=json", headers: { host: "fabric-hq.vercel.app" } } as any, jsonRes as any);
    expect(jsonRes.statusCode).toBe(401);

    // Unauthenticated view -> 401
    const viewRes = createMockRes();
    await handler({ method: "GET", url: "/api/dashboard?view=overview", headers: { host: "fabric-hq.vercel.app" } } as any, viewRes as any);
    expect(viewRes.statusCode).toBe(401);

    // Unauthenticated POST -> 401
    const postRes = createMockRes();
    await handler({ method: "POST", url: "/api/dashboard?action=ooda_dry_run", headers: { host: "fabric-hq.vercel.app" } } as any, postRes as any);
    expect(postRes.statusCode).toBe(401);
  });

  test("falls back to default operator ID when TELEGRAM_USER_ID is unset", async () => {
    delete process.env.TELEGRAM_USER_ID;
    let sentChatId = "";
    const ch = await createTelegramAuthChallenge({
      skipFirestore: true,
      fetcher: (async (_u: any, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}"));
        sentChatId = String(body.chat_id || "");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(ch.ok).toBe(true);
    expect(ch.telegramSent).toBe(true);
    expect(sentChatId).toBe("1131646846");
  });

  test("returns ok: false with clear error when Telegram sendMessage fails", async () => {
    const failedApi = await createTelegramAuthChallenge({
      skipFirestore: true,
      fetcher: (async () =>
        new Response(
          JSON.stringify({ ok: false, description: "Bad Request: chat not found" }),
          { status: 400 }
        )) as typeof fetch,
    });
    expect(failedApi.ok).toBe(false);
    expect(failedApi.telegramSent).toBe(false);
    expect(failedApi.error).toContain("Bad Request: chat not found");

    const missingToken = await createTelegramAuthChallenge({
      skipFirestore: true,
      botToken: "",
    });
    expect(missingToken.ok).toBe(false);
    expect(missingToken.telegramSent).toBe(false);
    expect(missingToken.error).toContain("TELEGRAM_BOT_TOKEN");
  });
});
