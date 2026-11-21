import type { IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import { FABRIC_MCP_TOOLS, executeFabricTool } from "../src/mcp/tools.js";
import { mintJwt, verifyJwt } from "../src/auth/jwt.js";

export const maxDuration = 60;

// Configurable Credentials
const EXPECTED_CLIENT_ID = process.env.MCP_CLIENT_ID || "fabric-gemini";
const EXPECTED_CLIENT_SECRET = process.env.MCP_CLIENT_SECRET || "fabric_mcp_sec_99a8b7c6";
const JWT_SIGNING_SECRET = process.env.MCP_JWT_SECRET || EXPECTED_CLIENT_SECRET;

// Active session registry for graceful SSE socket cleanup
const activeSseSessions = new Map<string, ServerResponse>();

function parseBasicAuth(header?: string): { clientId?: string; clientSecret?: string } {
  if (!header || !header.startsWith("Basic ")) return {};
  try {
    const creds = Buffer.from(header.slice(6), "base64").toString("utf-8");
    const [clientId, clientSecret] = creds.split(":");
    return { clientId, clientSecret };
  } catch {
    return {};
  }
}

function parseBearerToken(header?: string): string | undefined {
  if (!header || !header.startsWith("Bearer ")) return undefined;
  return header.slice(7).trim();
}

/**
 * Validates token statelessly.
 * Accepts direct client secret OR cryptographically verified HMAC-SHA256 signed JWTs.
 */
function isTokenValid(token?: string): boolean {
  if (!token) return false;
  const clean = token.trim();

  // 1. Direct master client secret / admin token
  if (clean === EXPECTED_CLIENT_SECRET) return true;

  // 2. Cryptographically verify stateless JWT
  const verification = verifyJwt(clean, JWT_SIGNING_SECRET);
  return verification.valid;
}

function authenticateRequest(req: IncomingMessage, url: URL): boolean {
  // 1. Query parameter token (?key=... or ?token=... or ?secret=...)
  const queryKey = url.searchParams.get("key") || url.searchParams.get("token") || url.searchParams.get("secret");
  if (isTokenValid(queryKey || undefined)) {
    return true;
  }

  // 2. Bearer token in Authorization header
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  const bearerToken = typeof authHeader === "string" ? parseBearerToken(authHeader) : undefined;
  if (isTokenValid(bearerToken)) {
    return true;
  }

  // 3. Basic Auth (Client ID & Client Secret)
  const basic = typeof authHeader === "string" ? parseBasicAuth(authHeader) : {};
  if (basic.clientId === EXPECTED_CLIENT_ID && basic.clientSecret === EXPECTED_CLIENT_SECRET) {
    return true;
  }

  // 4. Custom API key header (x-api-key)
  const xApiKey = req.headers["x-api-key"] as string | undefined;
  if (isTokenValid(xApiKey)) {
    return true;
  }

  return false;
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        reject(new Error("Request payload too large"));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // CORS configuration
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD, DELETE");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, mcp-session-id, last-event-id, x-api-key, X-Requested-With, Cache-Control"
  );
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id, Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === "DELETE") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const host = req.headers.host || "localhost";
  const proto = (req.headers["x-forwarded-proto"] as string) || "https";
  const url = new URL(req.url || "", `${proto}://${host}`);

  console.log(`[MCP Ingress] ${req.method} ${url.pathname}${url.search} | Auth: ${req.headers["authorization"] ? "present" : "none"} | Session: ${req.headers["mcp-session-id"] || "none"}`);

  // Action dispatcher for OAuth and Discovery
  const action = url.searchParams.get("action") || (url.pathname.endsWith("/token") ? "token" : undefined);

  // 1. OAuth Metadata Discovery (RFC 8414)
  if (action === "oauth-metadata" || url.pathname.includes(".well-known")) {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        issuer: `${proto}://${host}`,
        authorization_endpoint: `${proto}://${host}/api/mcp?action=authorize`,
        token_endpoint: `${proto}://${host}/api/mcp?action=token`,
        response_types_supported: ["code", "token"],
        grant_types_supported: ["client_credentials", "authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        scopes_supported: ["mcp:tools", "offline_access"],
      })
    );
    return;
  }

  // 2. OAuth Authorize Endpoint
  if (action === "authorize") {
    const redirectUri = url.searchParams.get("redirect_uri");
    const state = url.searchParams.get("state") || "";
    const clientId = url.searchParams.get("client_id") || EXPECTED_CLIENT_ID;

    // Mint stateless signed authorization code valid for 10 minutes
    const code = mintJwt(
      {
        sub: clientId,
        type: "auth_code",
        exp: Math.floor(Date.now() / 1000) + 600,
      },
      JWT_SIGNING_SECRET
    );

    if (redirectUri) {
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      if (state) target.searchParams.set("state", state);
      res.statusCode = 302;
      res.setHeader("Location", target.toString());
      res.end();
      return;
    }

    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(JSON.stringify({ code, state }));
    return;
  }

  // 3. OAuth Token Endpoint (Client Credentials & Authorization Code)
  if (action === "token") {
    const bodyStr = await readBody(req);
    let parsedBody: Record<string, string> = {};

    try {
      if (req.headers["content-type"]?.includes("application/json")) {
        parsedBody = JSON.parse(bodyStr || "{}");
      } else {
        const params = new URLSearchParams(bodyStr);
        params.forEach((v, k) => {
          parsedBody[k] = v;
        });
      }
    } catch {
      // ignore
    }

    const authHeader = req.headers["authorization"] || req.headers["Authorization"];
    const basic = typeof authHeader === "string" ? parseBasicAuth(authHeader) : {};

    const clientId = parsedBody.client_id || basic.clientId || url.searchParams.get("client_id");
    const clientSecret = parsedBody.client_secret || basic.clientSecret || url.searchParams.get("client_secret");
    const code = parsedBody.code || url.searchParams.get("code");
    const refreshTokenInput = parsedBody.refresh_token || url.searchParams.get("refresh_token");
    const grantType = parsedBody.grant_type || url.searchParams.get("grant_type");

    let isAuthorized = false;
    let subjectId = EXPECTED_CLIENT_ID;

    // Option A: Client Credentials grant
    if (clientId === EXPECTED_CLIENT_ID && clientSecret === EXPECTED_CLIENT_SECRET) {
      isAuthorized = true;
      subjectId = clientId;
    }

    // Option B: Authorization Code grant (stateless verification)
    if (!isAuthorized && code) {
      const codeCheck = verifyJwt(code, JWT_SIGNING_SECRET);
      if (codeCheck.valid && codeCheck.payload?.type === "auth_code") {
        isAuthorized = true;
        subjectId = codeCheck.payload.sub || EXPECTED_CLIENT_ID;
      }
    }

    // Option C: Refresh Token grant (stateless verification)
    if (!isAuthorized && (grantType === "refresh_token" || refreshTokenInput)) {
      const refreshCheck = verifyJwt(refreshTokenInput || "", JWT_SIGNING_SECRET);
      if (refreshCheck.valid && (refreshCheck.payload?.type === "refresh_token" || refreshCheck.payload?.type === "access_token")) {
        isAuthorized = true;
        subjectId = refreshCheck.payload.sub || EXPECTED_CLIENT_ID;
      }
    }

    if (!isAuthorized) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          error: "invalid_client",
          error_description: "Invalid Client ID, Client Secret, Authorization Code, or Refresh Token",
        })
      );
      return;
    }

    // Mint stateless signed access token valid for 24 hours (86400 seconds)
    const accessToken = mintJwt(
      {
        sub: subjectId,
        type: "access_token",
        scope: "mcp:tools offline_access",
      },
      JWT_SIGNING_SECRET
    );

    // Mint stateless signed refresh token valid for 30 days (Google Account Linking requirement)
    const refreshToken = mintJwt(
      {
        sub: subjectId,
        type: "refresh_token",
        scope: "mcp:tools offline_access",
        exp: Math.floor(Date.now() / 1000) + 30 * 86400,
      },
      JWT_SIGNING_SECRET
    );

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: "Bearer",
        expires_in: 86400,
        scope: "mcp:tools offline_access",
      })
    );
    return;
  }

  // 4. Authenticate incoming MCP requests
  const isAuthorized = authenticateRequest(req, url);
  if (!isAuthorized) {
    res.statusCode = 401;
    res.setHeader("WWW-Authenticate", 'Bearer realm="Fabric MCP Server"');
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Authentication required. Please configure OAuth Client ID and Secret in Gemini or provide 'Authorization: Bearer <secret>' / '?key=<secret>'.",
        },
        id: null,
      })
    );
    return;
  }

  // 5. GET Request: SSE Transport or Server Health / Capabilities
  if (req.method === "GET") {
    const isSse =
      req.headers["accept"]?.includes("text/event-stream") ||
      url.searchParams.get("stream") === "1" ||
      url.searchParams.get("transport") === "sse";

    const sessionId =
      (req.headers["mcp-session-id"] as string) ||
      url.searchParams.get("sessionId") ||
      crypto.randomUUID();

    if (isSse) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("mcp-session-id", sessionId);

      // Standard MCP SSE initial event (provide absolute URI so client is never misdirected)
      const endpointUri = `${proto}://${host}/mcp?sessionId=${sessionId}`;
      res.write(`event: endpoint\ndata: ${endpointUri}\n\n`);
      res.write(`: keep-alive (session ${sessionId})\n\n`);

      // Register session for coordinated socket recycling
      activeSseSessions.set(sessionId, res);

      // Graceful timeout: close connection after 10s of inactivity to recycle browser TCP socket
      const socketRecycleTimer = setTimeout(() => {
        try {
          res.write(`: done\n\n`);
          res.end();
        } catch {
          // ignore
        }
        activeSseSessions.delete(sessionId);
      }, 10000);

      if (typeof socketRecycleTimer.unref === "function") {
        socketRecycleTimer.unref();
      }

      req.on?.("close", () => {
        clearTimeout(socketRecycleTimer);
        activeSseSessions.delete(sessionId);
      });

      req.on?.("error", () => {
        clearTimeout(socketRecycleTimer);
        activeSseSessions.delete(sessionId);
      });

      return;
    }

    // Standard JSON status & tool list preview
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        {
          status: "online",
          server: "fabric-os-mcp",
          version: "1.0.0",
          transport: ["streamable-http", "sse"],
          auth: "authenticated",
          totalTools: FABRIC_MCP_TOOLS.length,
          tools: FABRIC_MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          endpoint: `${proto}://${host}/api/mcp`,
        },
        null,
        2
      )
    );
    return;
  }

  // 6. POST Request: JSON-RPC 2.0 Message Handler (Streamable HTTP)
  if (req.method === "POST") {
    let bodyText = "";
    try {
      bodyText = await readBody(req);
    } catch (err: any) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32700, message: `Parse error: ${err.message}` },
          id: null,
        })
      );
      return;
    }

    let payload: any;
    try {
      payload = JSON.parse(bodyText || "{}");
    } catch {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32700, message: "Invalid JSON format" },
          id: null,
        })
      );
      return;
    }

    const sessionId = (req.headers["mcp-session-id"] as string) || url.searchParams.get("sessionId") || crypto.randomUUID();
    res.setHeader("mcp-session-id", sessionId);

    // Process a single JSON-RPC call
    const processMessage = async (msg: any): Promise<any> => {
      const { id, method, params } = msg || {};

      switch (method) {
        case "initialize": {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2024-11-05",
              capabilities: {
                tools: { listChanged: false },
                logging: {},
              },
              serverInfo: {
                name: "fabric-os-mcp",
                version: "1.0.0",
              },
            },
          };
        }

        case "notifications/initialized": {
          return id ? { jsonrpc: "2.0", id, result: {} } : null;
        }

        case "ping": {
          return { jsonrpc: "2.0", id, result: {} };
        }

        case "tools/list": {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              tools: FABRIC_MCP_TOOLS,
            },
          };
        }

        case "tools/call": {
          const rawToolName = String(params?.name || "").trim();
          const toolName = rawToolName.toLowerCase().replace(/[\s-]+/g, "_");
          const toolArgs = params?.arguments || {};
          console.log(`[MCP Tool Executing] ${toolName} args:`, JSON.stringify(toolArgs));
          const toolResult = await executeFabricTool(toolName, toolArgs);
          console.log(`[MCP Tool Executed] ${toolName} isError:`, Boolean(toolResult.isError));

          // Recycle the associated SSE connection shortly after tool execution completes
          const sseRes = activeSseSessions.get(sessionId);
          if (sseRes) {
            setTimeout(() => {
              try {
                sseRes.write(`: complete\n\n`);
                sseRes.end();
              } catch {
                // ignore
              }
              activeSseSessions.delete(sessionId);
            }, 1000);
          }

          return {
            jsonrpc: "2.0",
            id,
            result: toolResult,
          };
        }

        case "resources/list": {
          return { jsonrpc: "2.0", id, result: { resources: [] } };
        }

        case "prompts/list": {
          return { jsonrpc: "2.0", id, result: { prompts: [] } };
        }

        default: {
          return {
            jsonrpc: "2.0",
            id: id || null,
            error: {
              code: -32601,
              message: `Method not found: ${method}`,
            },
          };
        }
      }
    };

    try {
      if (Array.isArray(payload)) {
        const results = (await Promise.all(payload.map(processMessage))).filter(Boolean);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(results));
      } else {
        const result = await processMessage(payload);
        if (!result) {
          res.statusCode = 204;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result));
      }
    } catch (err: any) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: `Internal error: ${err.message}` },
          id: payload?.id || null,
        })
      );
    }
    return;
  }

  res.statusCode = 405;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ error: "Method not allowed" }));
}
