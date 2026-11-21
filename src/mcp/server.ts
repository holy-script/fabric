#!/usr/bin/env bun
/**
 * The Fabric: Model Context Protocol (MCP) Server
 * Exposes Fabric OS Knowledge Graph (3,840+ items), 4F Telemetry,
 * Wearable Biometrics, and Polymath Council Deliberation via Stdio Transport.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { FABRIC_MCP_TOOLS, executeFabricTool } from "./tools.js";

export { FABRIC_MCP_TOOLS, executeFabricTool };

export function createFabricMcpServer() {
  const server = new Server(
    {
      name: "fabric-os-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: FABRIC_MCP_TOOLS };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    return await executeFabricTool(name, args);
  });

  return server;
}

// Run MCP stdio server
async function main() {
  const server = createFabricMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("🚀 The Fabric MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting Fabric MCP Server:", err);
  process.exit(1);
});
