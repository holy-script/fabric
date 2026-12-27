/**
 * Lightweight Gemini Multi-Step Planning Harness (`cloud/src/think.ts`).
 *
 * NOTE: `@cloudflare/think@0.26.1` requires `agents >= 0.38.0`, `ai ^7.0.0`,
 * `react ^19.0.0`, `@ai-sdk/react ^4.0.0`, and `@chat-adapter/telegram ^4.29.0`.
 * To avoid React/AI-SDK v7 bloat and keep compatibility with `agents@^0.37.1`,
 * this module provides a zero-bloat Gemini planning helper that natively reads
 * the WorkspaceAdapter + PropertyGraph and queues proposed actions through
 * ApprovalQueue (Human-in-the-Loop).
 */
import type { ApprovalQueue, ApprovalRecord } from "./approvals.js";
import type { PropertyGraph } from "./graph.js";
import type { WorkspaceAdapter } from "./workspace.js";

export interface ThinkPlanAction {
  actionType: "workspace_write" | "graph_upsert" | "skill_upsert" | "code_exec";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface ThinkPlanResult {
  source: "gemini" | "fallback";
  goal: string;
  reasoning: string;
  proposedActions: ThinkPlanAction[];
  queuedApprovals: ApprovalRecord[];
}

export async function planWithApprovalHarness(params: {
  goal: string;
  graph: PropertyGraph;
  workspace: WorkspaceAdapter;
  approvals: ApprovalQueue;
  geminiApiKey?: string;
  model?: string;
  queueApprovals?: boolean;
  fetcher?: typeof fetch;
}): Promise<ThinkPlanResult> {
  const { goal, graph, workspace, approvals, geminiApiKey } = params;
  const shouldQueue = params.queueApprovals ?? false;

  const constitution = await workspace.readFile("/constitution.md").catch(() => "");
  const relevantNodes = graph.searchNodes(goal, 5);
  const starvedNodes = graph.findStarvedNodes(3);

  const fallbackResult: ThinkPlanResult = {
    source: "fallback",
    goal,
    reasoning:
      relevantNodes.length > 0
        ? `Matched ${relevantNodes.length} graph node(s) for goal; proposing no automatic mutation without confirmation.`
        : `No matching graph nodes found; inspect starved nodes (${starvedNodes.map((n) => n.id).join(", ") || "none"}) before mutating state.`,
    proposedActions: [],
    queuedApprovals: [],
  };

  if (!geminiApiKey || !geminiApiKey.trim()) {
    return fallbackResult;
  }

  const fetcher = params.fetcher ?? globalThis.fetch;
  const model = params.model ?? "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`;

  const prompt = [
    "You are Fabric OS Cloud Brain planner.",
    "Given the operator goal, constitution, and graph context, output STRICT JSON:",
    '{ "reasoning": "...", "actions": [ { "actionType": "workspace_write"|"graph_upsert"|"skill_upsert"|"code_exec", "title": "...", "summary": "...", "payload": {} } ] }',
    "Keep actions minimal (0-2) and safe.",
    "",
    `Constitution:\n${constitution.slice(0, 800)}`,
    `Relevant Nodes: ${JSON.stringify(relevantNodes.map((n) => ({ id: n.id, title: n.title, state: n.state, next_atom: n.next_atom })))}`,
    `Goal: ${goal}`,
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const resp = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 500,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) return fallbackResult;

    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = (data.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
    const parsed = JSON.parse(raw) as {
      reasoning?: string;
      actions?: ThinkPlanAction[];
    };

    const allowedTypes = new Set([
      "workspace_write",
      "graph_upsert",
      "skill_upsert",
      "code_exec",
    ]);
    const actions = (Array.isArray(parsed.actions) ? parsed.actions : [])
      .filter((a) => a && allowedTypes.has(a.actionType) && a.title && a.summary)
      .slice(0, 3);

    const queuedApprovals: ApprovalRecord[] = [];
    if (shouldQueue) {
      for (const action of actions) {
        queuedApprovals.push(
          approvals.requestApproval({
            actionType: action.actionType,
            title: action.title,
            summary: action.summary,
            payload: action.payload ?? {},
          })
        );
      }
    }

    return {
      source: "gemini",
      goal,
      reasoning: parsed.reasoning || "Planned with Gemini context.",
      proposedActions: actions,
      queuedApprovals,
    };
  } catch {
    return fallbackResult;
  } finally {
    clearTimeout(timer);
  }
}
