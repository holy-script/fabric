/**
 * Fabric OS — Shared Stateless API & MCP Request Authenticator
 *
 * Supports:
 * 1. Query string secret/token (?key=..., ?token=..., ?secret=...)
 * 2. Bearer token (direct secret OR HMAC-SHA256 signed JWT)
 * 3. Basic Auth (clientId:clientSecret)
 * 4. Custom header (x-api-key)
 */

import type { IncomingMessage } from "http";
import { verifyJwt } from "./jwt.js";

export const EXPECTED_CLIENT_ID = process.env.MCP_CLIENT_ID || "fabric-gemini";
export const EXPECTED_CLIENT_SECRET = process.env.MCP_CLIENT_SECRET || "fabric_mcp_sec_99a8b7c6";
export const JWT_SIGNING_SECRET = process.env.MCP_JWT_SECRET || EXPECTED_CLIENT_SECRET;

export function parseBasicAuth(header?: string): { clientId?: string; clientSecret?: string } {
  if (!header || !header.startsWith("Basic ")) return {};
  try {
    const creds = Buffer.from(header.slice(6), "base64").toString("utf-8");
    const [clientId, clientSecret] = creds.split(":");
    return { clientId, clientSecret };
  } catch {
    return {};
  }
}

export function parseBearerToken(header?: string): string | undefined {
  if (!header || !header.startsWith("Bearer ")) return undefined;
  return header.slice(7).trim();
}

/**
 * Validates token statelessly.
 * Accepts direct client secret (or CRON_SECRET when allowed) OR cryptographically verified HMAC-SHA256 signed JWTs.
 */
export function isApiTokenValid(token?: string, options: { allowCronSecret?: boolean } = {}): boolean {
  if (!token) return false;
  const clean = token.trim();
  if (!clean) return false;

  // 1. Direct master client secret / admin token
  if (clean === EXPECTED_CLIENT_SECRET) return true;

  // 2. Optional Vercel CRON_SECRET or Cloud Brain FABRIC_API_SECRET
  if (
    options.allowCronSecret &&
    ((process.env.CRON_SECRET && clean === process.env.CRON_SECRET) ||
      (process.env.FABRIC_API_SECRET && clean === process.env.FABRIC_API_SECRET))
  ) {
    return true;
  }

  // 3. Cryptographically verify stateless JWT
  const verification = verifyJwt(clean, JWT_SIGNING_SECRET);
  return verification.valid;
}

/**
 * Authenticates an incoming HTTP request against query key, Bearer token, Basic auth, or x-api-key.
 */
export function authenticateApiRequest(
  req: IncomingMessage,
  url: URL,
  options: { allowCronSecret?: boolean } = {}
): boolean {
  // 1. Query parameter token (?key=... or ?token=... or ?secret=...)
  const queryKey =
    url.searchParams.get("key") ||
    url.searchParams.get("token") ||
    url.searchParams.get("secret");
  if (isApiTokenValid(queryKey || undefined, options)) {
    return true;
  }

  // 2. Bearer token in Authorization header
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  const bearerToken = typeof authHeader === "string" ? parseBearerToken(authHeader) : undefined;
  if (isApiTokenValid(bearerToken, options)) {
    return true;
  }

  // 3. Basic Auth (Client ID & Client Secret)
  const basic = typeof authHeader === "string" ? parseBasicAuth(authHeader) : {};
  if (basic.clientId === EXPECTED_CLIENT_ID && basic.clientSecret === EXPECTED_CLIENT_SECRET) {
    return true;
  }

  // 4. Custom API key header (x-api-key)
  const xApiKey = req.headers["x-api-key"] as string | undefined;
  if (isApiTokenValid(xApiKey, options)) {
    return true;
  }

  return false;
}
