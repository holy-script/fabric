import { getAgentByName, routeAgentRequest } from "agents";
import {
  FabricBrainAgent,
  type FabricBrainEnv,
} from "./agent.js";
import { isAuthorizedRequest } from "./auth.js";

export { FabricBrainAgent };
export type { FabricBrainEnv };

export default {
  async fetch(
    request: Request,
    env: FabricBrainEnv
  ): Promise<Response> {
    const agentResponse = await routeAgentRequest(request, env, {
      onBeforeRequest: async (req) => {
        if (!isAuthorizedRequest(req, env.FABRIC_API_SECRET)) {
          return new Response(
            JSON.stringify({ error: "Unauthorized: valid Bearer token required" }),
            {
              status: 401,
              headers: { "Content-Type": "application/json; charset=utf-8" },
            }
          );
        }
      },
      onBeforeConnect: async (req) => {
        if (!isAuthorizedRequest(req, env.FABRIC_API_SECRET)) {
          return new Response("Unauthorized", { status: 401 });
        }
      },
    });
    if (agentResponse) {
      return agentResponse;
    }

    const url = new URL(request.url);
    const isHealth = request.method.toUpperCase() === "GET" && url.pathname === "/health";
    if (!isHealth && !isAuthorizedRequest(request, env.FABRIC_API_SECRET)) {
      return new Response(
        JSON.stringify({ error: "Unauthorized: valid Bearer token required" }),
        {
          status: 401,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }
      );
    }

    const brain = await getAgentByName(env.FABRIC_BRAIN, "primary");
    return brain.fetch(request);
  },

  async scheduled(
    _controller: ScheduledController,
    env: FabricBrainEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const brain = await getAgentByName(env.FABRIC_BRAIN, "primary");
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (env.FABRIC_API_SECRET) {
          headers["Authorization"] = `Bearer ${env.FABRIC_API_SECRET}`;
        }
        await brain.fetch(
          new Request("http://internal/internal/alarm", {
            method: "POST",
            headers,
          })
        );
      })()
    );
  },
};
