import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import handler from "../api/mcp.js";
import { EventEmitter } from "events";

function createMockHttpReqRes(options: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  const req = new EventEmitter() as any;
  req.method = options.method || "GET";
  req.url = options.url || "/api/mcp";
  req.headers = options.headers || {};

  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: "",
    setHeader(k: string, v: string) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k: string) {
      return this.headers[k.toLowerCase()];
    },
    write(chunk: any) {
      this.body += chunk.toString();
    },
    end(chunk?: any) {
      if (chunk) this.body += chunk.toString();
      this.finished = true;
    },
    finished: false,
  } as any;

  // Simulate streaming body
  setTimeout(() => {
    if (options.body) {
      req.emit("data", Buffer.from(options.body));
    }
    req.emit("end");
  }, 5);

  return { req, res };
}

describe("Fabric OS — Public HTTP/SSE MCP Server & OAuth Gateway QC Suite", () => {
  const TEST_CLIENT_ID = "fabric-gemini";
  const TEST_CLIENT_SECRET = "fabric_mcp_sec_99a8b7c6";
  const BASIC_AUTH = `Basic ${Buffer.from(`${TEST_CLIENT_ID}:${TEST_CLIENT_SECRET}`).toString("base64")}`;
  const TEST_MEMORY_KEY = `mcp_qc_meal_prep_${Date.now()}`;
  let mintedJwtToken = "";
  let tempDir = "";
  let prevMemoryFile: string | undefined;
  let prevSkipFirestore: string | undefined;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-mcp-http-test-"));
    prevMemoryFile = process.env.FABRIC_MEMORY_FILE;
    prevSkipFirestore = process.env.FABRIC_SKIP_FIRESTORE;
    process.env.FABRIC_MEMORY_FILE = path.join(tempDir, "records.json");
    process.env.FABRIC_SKIP_FIRESTORE = "1";
  });

  afterAll(() => {
    if (prevMemoryFile === undefined) {
      delete process.env.FABRIC_MEMORY_FILE;
    } else {
      process.env.FABRIC_MEMORY_FILE = prevMemoryFile;
    }
    if (prevSkipFirestore === undefined) {
      delete process.env.FABRIC_SKIP_FIRESTORE;
    } else {
      process.env.FABRIC_SKIP_FIRESTORE = prevSkipFirestore;
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("1. Rejects unauthenticated requests with strict 401 Unauthorized", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: "/api/mcp",
    });

    await handler(req, res);
    expect(res.statusCode).toBe(401);
    expect(res.getHeader("www-authenticate")).toContain('Bearer realm="Fabric MCP Server"');
  });

  it("2. Rejects forged or invalid Bearer tokens with 401 Unauthorized", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: "/api/mcp",
      headers: {
        authorization: "Bearer fake_forged_token_xyz123",
      },
    });

    await handler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it("3. Returns OAuth metadata discovery (RFC 8414) without authentication", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: "/api/mcp?action=oauth-metadata",
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.authorization_endpoint).toContain("/api/mcp?action=authorize");
    expect(json.token_endpoint).toContain("/api/mcp?action=token");
    expect(json.grant_types_supported).toContain("client_credentials");
  });

  it("4. Issues stateless HMAC-SHA256 signed JWT via OAuth Token endpoint", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp?action=token",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        grant_type: "client_credentials",
        client_id: TEST_CLIENT_ID,
        client_secret: TEST_CLIENT_SECRET,
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.access_token).toBeDefined();
    expect(json.refresh_token).toBeDefined();
    expect(json.token_type).toBe("Bearer");
    expect(json.expires_in).toBe(86400);

    // Save minted token for subsequent tests
    mintedJwtToken = json.access_token;
    // Verify it has 3 parts (header.payload.signature)
    expect(mintedJwtToken.split(".").length).toBe(3);
    expect(json.refresh_token.split(".").length).toBe(3);
  });

  it("4b. Refreshes access token via grant_type=refresh_token", async () => {
    const { req: tokenReq, res: tokenRes } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp?action=token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=client_credentials&client_id=${TEST_CLIENT_ID}&client_secret=${TEST_CLIENT_SECRET}`,
    });
    await handler(tokenReq, tokenRes);
    const initial = JSON.parse(tokenRes.body);

    const { req: refReq, res: refRes } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp?action=token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=refresh_token&refresh_token=${initial.refresh_token}`,
    });
    await handler(refReq, refRes);
    expect(refRes.statusCode).toBe(200);
    const refreshed = JSON.parse(refRes.body);
    expect(refreshed.access_token).toBeDefined();
    expect(refreshed.access_token.split(".").length).toBe(3);
  });

  it("5. Authenticates successfully with the minted stateless JWT Bearer token", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
      },
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.status).toBe("online");
    expect(json.server).toBe("fabric-os-mcp");
    expect(json.totalTools).toBe(5);
  });

  it("6. Authenticates successfully with Basic Auth (Client ID & Client Secret)", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: "/api/mcp",
      headers: {
        authorization: BASIC_AUTH,
      },
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.totalTools).toBe(5);
    const toolNames = json.tools.map((t: any) => t.name);
    expect(toolNames).toContain("fabric_search_knowledge");
    expect(toolNames).toContain("fabric_memory_read");
    expect(toolNames).toContain("fabric_memory_write");
    expect(toolNames).toContain("fabric_cron_read");
    expect(toolNames).toContain("fabric_cron_write");
  });

  it("7. Authenticates successfully with direct query key parameter", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: `/api/mcp?key=${TEST_CLIENT_SECRET}`,
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.status).toBe("online");
  });

  it("8. Handles MCP SSE connection stream request with valid JWT and endpoint event", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "GET",
      url: `/api/mcp?stream=1`,
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        accept: "text/event-stream",
      },
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.getHeader("content-type")).toContain("text/event-stream");
    expect(res.body).toContain("event: endpoint");
    expect(res.body).toContain("/mcp?sessionId=");
  });

  it("9. Handles MCP JSON-RPC 'initialize' call with valid JWT", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "gemini", version: "1.0.0" },
        },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.jsonrpc).toBe("2.0");
    expect(json.id).toBe(1);
    expect(json.result.serverInfo.name).toBe("fabric-os-mcp");
    expect(json.result.capabilities.tools).toBeDefined();
  });

  it("10. Handles MCP JSON-RPC 'tools/list' exposing EXACTLY 5 active tools", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.tools).toBeInstanceOf(Array);
    expect(json.result.tools.length).toBe(5);
    const names = json.result.tools.map((t: any) => t.name);
    expect(names).toEqual([
      "fabric_search_knowledge",
      "fabric_memory_read",
      "fabric_memory_write",
      "fabric_cron_read",
      "fabric_cron_write",
    ]);

    // Verify MCP tool annotations for Google Gemini read/write permissions
    const searchTool = json.result.tools.find((t: any) => t.name === "fabric_search_knowledge");
    const readTool = json.result.tools.find((t: any) => t.name === "fabric_memory_read");
    const writeTool = json.result.tools.find((t: any) => t.name === "fabric_memory_write");
    const cronReadTool = json.result.tools.find((t: any) => t.name === "fabric_cron_read");
    const cronWriteTool = json.result.tools.find((t: any) => t.name === "fabric_cron_write");

    expect(searchTool.annotations?.readOnlyHint).toBe(true);
    expect(searchTool.annotations?.destructiveHint).toBe(false);
    expect(readTool.annotations?.readOnlyHint).toBe(true);
    expect(readTool.annotations?.destructiveHint).toBe(false);
    expect(writeTool.annotations?.readOnlyHint).toBe(false);
    expect(cronReadTool.annotations?.readOnlyHint).toBe(true);
    expect(cronReadTool.annotations?.destructiveHint).toBe(false);
    expect(cronWriteTool.annotations?.readOnlyHint).toBe(false);
    expect(cronWriteTool.annotations?.destructiveHint).toBe(false);
  });

  it("11. Handles MCP JSON-RPC 'tools/call' for fabric_memory_write (initial version)", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "fabric_memory_write",
          arguments: {
            domain: "vitality",
            key: TEST_MEMORY_KEY,
            title: "High-Protein Lentil & Kale Soup Prep",
            content: "Batch prep on Sunday: red lentils, chopped kale, lemon, garlic broth.",
            type: "plan",
          },
        },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(json.result.content[0].text).toContain("`v1` (Initial version)");
  });

  it("12. Handles MCP JSON-RPC 'tools/call' for fabric_memory_write (supersedes duplicate)", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "fabric_memory_write",
          arguments: {
            domain: "vitality",
            key: TEST_MEMORY_KEY,
            title: "High-Protein Lentil & Kale Soup Prep (v2 with Chia Seed Booster)",
            content: "Updated recipe: add 2 tbsp chia seeds and hemp hearts after simmering.",
            type: "plan",
          },
        },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(json.result.content[0].text).toContain("`v2` (Superseded previous v1 — duplicate prevented)");
  });

  it("13. Handles MCP JSON-RPC 'tools/call' for fabric_memory_read", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "fabric_memory_read",
          arguments: {
            domain: "vitality",
            query: TEST_MEMORY_KEY,
          },
        },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.content[0].text).toContain("Fabric OS Working Memory");
    expect(json.result.content[0].text).toContain(TEST_MEMORY_KEY);
    expect(json.result.content[0].text).toContain("v2");
  });

  it("14. Rejects calls to inactive tools under testing with a clear notice", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "fabric_convene_council",
          arguments: { dilemma: "Test dilemma" },
        },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.isError).toBe(true);
    expect(json.result.content[0].text).toContain("inactive / under testing");
  });

  it("15. Advertises resources capability on initialize", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.result.capabilities.resources).toBeDefined();
  });

  it("16. Lists all 3 ui://fabric/* MCP App resources with text/html;profile=mcp-app", async () => {
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 8,
        method: "resources/list",
        params: {},
      }),
    });

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    const resources = json.result.resources as Array<any>;
    expect(resources.length).toBe(3);
    const uris = resources.map((r) => r.uri);
    expect(uris).toContain("ui://fabric/cockpit");
    expect(uris).toContain("ui://fabric/quests");
    expect(uris).toContain("ui://fabric/knowledge");
    for (const r of resources) {
      expect(r.mimeType).toBe("text/html;profile=mcp-app");
    }
  });

  it("17. Reads all 3 MCP App HTML resources and rejects unknown URIs", async () => {
    for (const uri of [
      "ui://fabric/cockpit",
      "ui://fabric/quests",
      "ui://fabric/knowledge",
    ]) {
      const { req, res } = createMockHttpReqRes({
        method: "POST",
        url: "/api/mcp",
        headers: {
          authorization: `Bearer ${mintedJwtToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: `read-${uri}`,
          method: "resources/read",
          params: { uri },
        }),
      });
      await handler(req, res);
      expect(res.statusCode).toBe(200);
      const json = JSON.parse(res.body);
      expect(json.result.contents[0].uri).toBe(uri);
      expect(json.result.contents[0].mimeType).toBe("text/html;profile=mcp-app");
      expect(json.result.contents[0].text).toContain("<!DOCTYPE html>");
      expect(json.result.contents[0].text).toContain("Space Grotesk");
    }

    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/mcp",
      headers: {
        authorization: `Bearer ${mintedJwtToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "read-missing",
        method: "resources/read",
        params: { uri: "ui://fabric/does-not-exist" },
      }),
    });
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.error).toBeDefined();
    expect(json.error.code).toBe(-32002);
  });
});
