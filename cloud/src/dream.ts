import type { GraphNode, PropertyGraph } from "./graph.js";
import type { WorkspaceAdapter } from "./workspace.js";

export interface DreamConsolidationOptions {
  now?: Date;
  lastDreamAt?: string | null;
  dryRun?: boolean;
  promotionThreshold?: number;
  staleDays?: number;
}

export interface DreamConsolidationReport {
  dryRun: boolean;
  ranAt: string;
  since: string | null;
  signalAudit: {
    interactionCount: number;
    humanSignalCount: number;
    freshSensorCount: number;
    freshSources: string[];
    recentlyTouchedNodes: string[];
  };
  promotedNodes: Array<{ id: string; title: string; sessionsCount: number }>;
  staleCandidates: Array<{ id: string; title: string; daysUntouched: number }>;
  journalPath: string;
  journalWritten: boolean;
  journalMarkdown: string;
}

export const DREAM_JOURNAL_PATH = "/memory/dream-latest.md";

export async function runDreamConsolidation(params: {
  graph: PropertyGraph;
  workspace: WorkspaceAdapter;
  options?: DreamConsolidationOptions;
}): Promise<DreamConsolidationReport> {
  const { graph, workspace } = params;
  const opts = params.options ?? {};
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const dryRun = opts.dryRun ?? false;
  const promotionThreshold = opts.promotionThreshold ?? 3;
  const staleDays = opts.staleDays ?? 14;
  const since = opts.lastDreamAt ?? null;

  // Phase 1: Signal Audit
  const interactions = graph.getInteractionsSince(since);
  const humanSignalCount = interactions.filter((i) =>
    ["human_signal", "human_message", "user_message", "probe_response", "manual_touch", "node_touch", "busy"].includes(i.kind)
  ).length;
  const freshSensors = graph.getFreshSensors(now);
  const allNodes = graph.listAllNodes(500);

  const sinceMs = since ? Date.parse(since) : NaN;
  const recentlyTouchedNodes = allNodes
    .filter((n) => {
      if (!n.last_touched_at) return false;
      if (!Number.isFinite(sinceMs)) return true;
      return Date.parse(n.last_touched_at) >= sinceMs;
    })
    .map((n) => n.id);

  // Phase 2: Promotion & Stale Detection (non-destructive)
  const promotedNodes: Array<{ id: string; title: string; sessionsCount: number }> = [];
  const staleCandidates: Array<{ id: string; title: string; daysUntouched: number }> = [];

  for (const node of allNodes) {
    if (
      node.evolution_status === "experiment" &&
      node.sessions_count >= promotionThreshold
    ) {
      promotedNodes.push({
        id: node.id,
        title: node.title,
        sessionsCount: node.sessions_count,
      });
      if (!dryRun) {
        graph.upsertNode({
          id: node.id,
          title: node.title,
          evolution_status: "proven",
          now,
        });
      }
    }

    if (node.state === "active") {
      const refIso = node.last_touched_at ?? node.updated_at ?? node.created_at;
      const refMs = Date.parse(refIso);
      if (Number.isFinite(refMs)) {
        const daysUntouched = (now.getTime() - refMs) / 86_400_000;
        if (daysUntouched >= staleDays) {
          staleCandidates.push({
            id: node.id,
            title: node.title,
            daysUntouched: Math.floor(daysUntouched),
          });
        }
      }
    }
  }

  // Phase 3: Workspace Snapshot
  const journalMarkdown = formatDreamJournal({
    ranAt: nowIso,
    since,
    dryRun,
    interactionCount: interactions.length,
    humanSignalCount,
    freshSources: freshSensors.map((s) => s.source),
    recentlyTouchedNodes,
    promotedNodes,
    staleCandidates,
    activeCount: allNodes.filter((n: GraphNode) => n.state === "active").length,
  });

  let journalWritten = false;
  if (!dryRun) {
    await workspace.writeFile(DREAM_JOURNAL_PATH, journalMarkdown);
    journalWritten = true;
  }

  return {
    dryRun,
    ranAt: nowIso,
    since,
    signalAudit: {
      interactionCount: interactions.length,
      humanSignalCount,
      freshSensorCount: freshSensors.length,
      freshSources: freshSensors.map((s) => s.source),
      recentlyTouchedNodes,
    },
    promotedNodes,
    staleCandidates,
    journalPath: DREAM_JOURNAL_PATH,
    journalWritten,
    journalMarkdown,
  };
}

function formatDreamJournal(data: {
  ranAt: string;
  since: string | null;
  dryRun: boolean;
  interactionCount: number;
  humanSignalCount: number;
  freshSources: string[];
  recentlyTouchedNodes: string[];
  promotedNodes: Array<{ id: string; title: string; sessionsCount: number }>;
  staleCandidates: Array<{ id: string; title: string; daysUntouched: number }>;
  activeCount: number;
}): string {
  const promotedLines =
    data.promotedNodes.length > 0
      ? data.promotedNodes.map(
          (n) => `- **${n.title}** (\`${n.id}\`) — ${n.sessionsCount} sessions → \`proven\``
        )
      : ["- None this cycle"];

  const staleLines =
    data.staleCandidates.length > 0
      ? data.staleCandidates.map(
          (n) => `- **${n.title}** (\`${n.id}\`) — ${n.daysUntouched}d untouched`
        )
      : ["- None flagged"];

  return [
    `# Fabric OS — Nightly Dream Consolidation`,
    ``,
    `- **Ran at:** ${data.ranAt}`,
    `- **Window since:** ${data.since ?? "genesis"}`,
    `- **Mode:** ${data.dryRun ? "dry-run" : "live"}`,
    ``,
    `## Phase 1: Signal Audit`,
    `- Interactions: ${data.interactionCount} (${data.humanSignalCount} human signals)`,
    `- Fresh sensors (${data.freshSources.length}): ${data.freshSources.join(", ") || "none"}`,
    `- Active nodes: ${data.activeCount}`,
    `- Recently touched (${data.recentlyTouchedNodes.length}): ${data.recentlyTouchedNodes.join(", ") || "none"}`,
    ``,
    `## Phase 2: Promotions & Stale Candidates`,
    `### Promoted (\`experiment\` → \`proven\`)`,
    ...promotedLines,
    ``,
    `### Stale Candidates (>= 14d untouched, non-destructive)`,
    ...staleLines,
    ``,
  ].join("\n");
}
