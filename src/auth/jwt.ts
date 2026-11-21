/**
 * Fabric OS — Stateless Cryptographic JWT & OAuth Token Engine
 * Implements HMAC-SHA256 signed JWTs with constant-time verification.
 * Enables zero-state, multi-container serverless verification across Vercel regions.
 */

import crypto from "crypto";

export interface FabricJwtPayload {
  sub: string;
  iss: string;
  iat: number;
  exp: number;
  scope?: string;
  type?: "access_token" | "auth_code" | string;
  [key: string]: any;
}

export function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf-8") : input;
  return buf.toString("base64url");
}

export function base64UrlDecode(str: string): string {
  return Buffer.from(str, "base64url").toString("utf-8");
}

/**
 * Mints an HMAC-SHA256 signed JWT.
 */
export function mintJwt(
  claims: Partial<FabricJwtPayload> & { sub: string },
  secret: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = {
    alg: "HS256",
    typ: "JWT",
  };

  const payload: FabricJwtPayload = {
    iss: "fabric-os",
    iat: claims.iat || now,
    exp: claims.exp || now + 86400, // 24 hour default TTL
    scope: claims.scope || "mcp:tools",
    type: claims.type || "access_token",
    ...claims,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac("sha256", secret)
    .update(dataToSign)
    .digest("base64url");

  return `${dataToSign}.${signature}`;
}

/**
 * Statelessly verifies an HMAC-SHA256 signed JWT.
 * Validates cryptographic signature, expiration timestamp, and issuer.
 */
export function verifyJwt(
  token: string,
  secret: string
): { valid: boolean; payload?: FabricJwtPayload; error?: string } {
  if (!token || typeof token !== "string") {
    return { valid: false, error: "missing_token" };
  }

  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    return { valid: false, error: "malformed_jwt" };
  }

  const [encodedHeader, encodedPayload, signature] = parts;
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(dataToSign)
    .digest("base64url");

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSignature);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, error: "invalid_signature" };
  }

  try {
    const payloadStr = base64UrlDecode(encodedPayload);
    const payload = JSON.parse(payloadStr) as FabricJwtPayload;

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === "number" && payload.exp < now) {
      return { valid: false, error: "token_expired", payload };
    }

    if (payload.iss && payload.iss !== "fabric-os") {
      return { valid: false, error: "invalid_issuer", payload };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, error: "invalid_payload_json" };
  }
}
