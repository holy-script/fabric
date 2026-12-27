/**
 * Fabric OS — MCP Apps (`ui://` Interactive HTML Resources)
 *
 * Exposes 3 self-contained, warm dark amber-wood styled HTML widgets using
 * `mimeType: "text/html;profile=mcp-app"` for MCP App-capable clients:
 *   1. `ui://fabric/cockpit`   — Live Mission Control Overview (Cloud Brain, 5-provider Quota Burn, Approvals, Sonic Mind)
 *   2. `ui://fabric/quests`    — Autonomous Digital Twin Quest Board
 *   3. `ui://fabric/knowledge` — Knowledge Vault & Recent Saved Reels Explorer
 */

import { aggregateCockpitSnapshot, type CockpitSnapshot } from "../web/cockpit-api.js";
import { listRecentKnowledgeItems } from "../db/firestore.js";
import { getOrLoadGraph } from "../graph/query.js";
import type { KnowledgeItem } from "../db/types.js";

export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

export interface FabricMcpResourceMeta {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
}

export const FABRIC_MCP_RESOURCES: FabricMcpResourceMeta[] = [
  {
    uri: "ui://fabric/cockpit",
    name: "fabric-cockpit",
    title: "Fabric Mission Control",
    description:
      "Interactive live overview of Cloud Brain status, 5-provider free LLM Quota Burn, pending approvals, active quests, crons, and Sonic Mind sync.",
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    uri: "ui://fabric/quests",
    name: "fabric-quests",
    title: "Digital Twin Quest Board",
    description:
      "Autonomous Digital Twin quest queue with status, priority, run counts, critique scores, and latest artifact excerpts.",
    mimeType: MCP_APP_MIME_TYPE,
  },
  {
    uri: "ui://fabric/knowledge",
    name: "fabric-knowledge",
    title: "Knowledge Vault & Saved Reels",
    description:
      "Knowledge Graph overview merged with the latest Firestore-ingested Instagram Reels, tags, quadrant badges, and actionable takeaways.",
    mimeType: MCP_APP_MIME_TYPE,
  },
];

export function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderShell(title: string, subtitle: string, bodyHtml: string): string {
  const baseUrl = (process.env.FABRIC_PUBLIC_URL || "https://fabric-one-sage.vercel.app").replace(/\/+$/, "");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Fabric OS</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #120E0B;
      --surface: #1B1511;
      --surface-2: #241C16;
      --border: #362A20;
      --amber: #D98A3C;
      --amber-dim: #9E6227;
      --text: #F4EDE4;
      --muted: #A99B8C;
      --ok: #6FB37F;
      --warn: #E2A84B;
      --err: #D96B52;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px;
      background: radial-gradient(circle at top right, #231911 0%, var(--bg) 55%);
      color: var(--text);
      font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, sans-serif;
      line-height: 1.45;
    }
    .header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    h1 { margin: 0; font-size: 1.2rem; color: var(--amber); letter-spacing: -0.02em; }
    .sub { color: var(--muted); font-size: 0.8rem; margin-top: 2px; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.72rem;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      white-space: nowrap;
    }
    .pill.ok { border-color: rgba(111,179,127,0.45); color: var(--ok); }
    .pill.warn { border-color: rgba(226,168,75,0.45); color: var(--warn); }
    .pill.err { border-color: rgba(217,107,82,0.45); color: var(--err); }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
      margin-bottom: 10px;
    }
    .kpi { font-size: 1.35rem; font-weight: 700; color: var(--text); margin-top: 4px; }
    .label { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .bar-wrap {
      height: 7px;
      background: var(--surface-2);
      border-radius: 999px;
      overflow: hidden;
      margin-top: 5px;
    }
    .bar-fill { height: 100%; background: linear-gradient(90deg, var(--amber-dim), var(--amber)); border-radius: 999px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .list-item { padding: 10px 0; border-bottom: 1px solid rgba(54,42,32,0.65); }
    .list-item:last-child { border-bottom: none; padding-bottom: 0; }
    .tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
    .tag { font-size: 0.68rem; color: var(--amber); background: rgba(217,138,60,0.12); padding: 1px 6px; border-radius: 6px; }
    a { color: var(--amber); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .footer {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div class="sub">${escapeHtml(subtitle)}</div>
    </div>
    <a class="pill" href="${escapeHtml(baseUrl)}/dashboard" target="_blank" rel="noopener noreferrer">Open Mission Control ↗</a>
  </div>
  ${bodyHtml}
  <div class="footer">
    <span>Fabric OS · System-of-Systems V1</span>
    <span>Rendered ${escapeHtml(new Date().toISOString().slice(0, 19).replace("T", " "))} UTC</span>
  </div>
</body>
</html>`;
}

export function renderCockpitWidgetHtml(snapshot: CockpitSnapshot): string {
  const cloudOnline = snapshot.cloud.configured && snapshot.cloud.reachable;
  const quotas = (snapshot.cloud.quotas as any) || null;
  const providers: Array<any> = Array.isArray(quotas?.providers) ? quotas.providers : [];
  const questsList: Array<any> = Array.isArray((snapshot.cloud.quests as any)?.quests)
    ? (snapshot.cloud.quests as any).quests
    : [];
  const approvalsList: Array<any> = Array.isArray((snapshot.cloud.approvals as any)?.approvals)
    ? (snapshot.cloud.approvals as any).approvals
    : [];
  const activeQuests = questsList.filter((q) => q.status === "active").length;
  const pendingApprovals = approvalsList.filter((a) => !a.status || a.status === "pending").length;
  const activeCrons = snapshot.gateway.crons.filter((c) => c.enabled).length;

  const kpis = `
    <div class="grid">
      <div class="card">
        <div class="label">Cloud Brain</div>
        <div class="kpi"><span class="pill ${cloudOnline ? "ok" : "warn"}">${cloudOnline ? "● Online" : "○ Degraded"}</span></div>
      </div>
      <div class="card">
        <div class="label">Active Quests</div>
        <div class="kpi">${activeQuests} <span class="sub">/ ${questsList.length}</span></div>
      </div>
      <div class="card">
        <div class="label">Pending Approvals</div>
        <div class="kpi">${pendingApprovals}</div>
      </div>
      <div class="card">
        <div class="label">Active Crons</div>
        <div class="kpi">${activeCrons}</div>
      </div>
      <div class="card">
        <div class="label">Sonic Mind</div>
        <div class="kpi">${snapshot.gateway.sonicMind.songsCount} <span class="sub">songs</span></div>
      </div>
    </div>`;

  const providerRows = providers.length
    ? providers
        .map((p) => {
          const pct = Math.max(0, Math.min(100, Number(p.utilizationPct || 0)));
          const badgeCls = p.inCooldown ? "err" : p.configured ? "ok" : "warn";
          const statusTxt = p.inCooldown ? "cooldown" : p.configured ? `${pct}%` : "off";
          return `
            <div class="list-item">
              <div class="row">
                <strong>${escapeHtml(p.label || p.providerId)}</strong>
                <span class="pill ${badgeCls}">${escapeHtml(statusTxt)} · ${escapeHtml(p.requestsUsed ?? 0)}/${escapeHtml(p.dailyRequestLimit ?? 0)} req</span>
              </div>
              <div class="bar-wrap"><div class="bar-fill" style="width:${pct}%"></div></div>
            </div>`;
        })
        .join("")
    : `<div class="sub">Quota telemetry unavailable (Cloud Brain offline or unconfigured).</div>`;

  const body = `
    ${kpis}
    <div class="card">
      <div class="label" style="margin-bottom:8px;">Free LLM Quota Burn (80/20 Policy · ${escapeHtml(quotas?.configuredProviders ?? 0)} Providers)</div>
      ${providerRows}
    </div>`;

  return renderShell(
    "Fabric Mission Control",
    "Dual-Brain Cortex (Cloudflare Workers) + Gateway (Vercel/Firestore)",
    body
  );
}

export function renderQuestsWidgetHtml(snapshot: CockpitSnapshot): string {
  const questsList: Array<any> = Array.isArray((snapshot.cloud.quests as any)?.quests)
    ? (snapshot.cloud.quests as any).quests
    : [];

  const body = questsList.length
    ? questsList
        .map((q) => {
          const statusCls = q.status === "active" ? "ok" : q.status === "paused" ? "warn" : "";
          const score = q.last_critique_score ? ` · Critique ${escapeHtml(q.last_critique_score)}/10` : "";
          const excerpt = q.last_summary || q.goal || "";
          return `
            <div class="card">
              <div class="row">
                <strong>${escapeHtml(q.title || q.slug)}</strong>
                <span class="pill ${statusCls}">${escapeHtml(q.status || "queued")} · P${escapeHtml(q.priority ?? 5)}</span>
              </div>
              <div class="sub" style="margin-top:4px;">Kind: ${escapeHtml(q.kind || "research")} · Runs: ${escapeHtml(q.runs_count ?? 0)}${score}</div>
              <div style="margin-top:6px; font-size:0.86rem;">${escapeHtml(String(excerpt).slice(0, 260))}</div>
            </div>`;
        })
        .join("")
    : `<div class="card"><div class="sub">No autonomous quests found yet or Cloud Brain is currently unreachable.</div></div>`;

  return renderShell(
    "Digital Twin Quest Board",
    "Autonomous background research & engineering loops powered by Quota-Burn waterfall",
    body
  );
}

export function renderKnowledgeWidgetHtml(params: {
  totalGraphNodes: number;
  totalGraphEdges: number;
  recentItems: KnowledgeItem[];
}): string {
  const kpis = `
    <div class="grid">
      <div class="card">
        <div class="label">Graph Nodes</div>
        <div class="kpi">${escapeHtml(params.totalGraphNodes)}</div>
      </div>
      <div class="card">
        <div class="label">Graph Synapses</div>
        <div class="kpi">${escapeHtml(params.totalGraphEdges)}</div>
      </div>
      <div class="card">
        <div class="label">Live Recent Cards</div>
        <div class="kpi">${escapeHtml(params.recentItems.length)}</div>
      </div>
    </div>`;

  const itemsHtml = params.recentItems.length
    ? params.recentItems
        .map((item) => {
          const tagsHtml = (item.tags || [])
            .slice(0, 5)
            .map((t) => `<span class="tag">#${escapeHtml(t)}</span>`)
            .join("");
          const srcLink = item.sourceUrl
            ? `<a href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`
            : "";
          return `
            <div class="list-item">
              <div class="row">
                <strong>${escapeHtml(item.title)}</strong>
                <span class="pill ok">${escapeHtml(item.quadrant || "Facts")}</span>
              </div>
              <div class="sub" style="margin-top:3px;">${escapeHtml(item.actionableTakeaway || String(item.content || "").slice(0, 180))}</div>
              <div class="row" style="margin-top:6px;">
                <div class="tags">${tagsHtml}</div>
                <span class="sub">${srcLink}</span>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="sub">No recent Firestore cards loaded yet. Share an Instagram Reel or run <code>/syncig</code>.</div>`;

  const body = `
    ${kpis}
    <div class="card">
      <div class="label" style="margin-bottom:8px;">Latest Ingested Reels & Knowledge Cards</div>
      ${itemsHtml}
    </div>`;

  return renderShell(
    "Knowledge Vault & Saved Reels",
    "Curated 4F constellation + live Firestore cloud reel overlay",
    body
  );
}

export interface ReadResourceResult {
  found: boolean;
  uri: string;
  mimeType: string;
  text: string;
}

export async function readFabricMcpResource(
  uri: string,
  deps?: {
    getSnapshot?: () => Promise<CockpitSnapshot>;
    getRecentItems?: (limit?: number) => Promise<KnowledgeItem[]>;
    getGraphStats?: () => Promise<{ nodes: number; edges: number }>;
  }
): Promise<ReadResourceResult> {
  const cleanUri = (uri || "").trim();

  if (cleanUri === "ui://fabric/cockpit" || cleanUri === "ui://fabric/quests") {
    const getSnapshot = deps?.getSnapshot ?? (() => aggregateCockpitSnapshot());
    const snapshot = await getSnapshot();
    const html =
      cleanUri === "ui://fabric/cockpit"
        ? renderCockpitWidgetHtml(snapshot)
        : renderQuestsWidgetHtml(snapshot);
    return {
      found: true,
      uri: cleanUri,
      mimeType: MCP_APP_MIME_TYPE,
      text: html,
    };
  }

  if (cleanUri === "ui://fabric/knowledge") {
    const getRecentItems =
      deps?.getRecentItems ?? ((limit = 20) => listRecentKnowledgeItems(limit));
    const getGraphStats =
      deps?.getGraphStats ??
      (async () => {
        try {
          const g = await getOrLoadGraph();
          return { nodes: g.nodes.length, edges: g.edges.length };
        } catch {
          return { nodes: 97, edges: 213 };
        }
      });

    const [recentItems, stats] = await Promise.all([
      getRecentItems(20).catch(() => []),
      getGraphStats(),
    ]);

    return {
      found: true,
      uri: cleanUri,
      mimeType: MCP_APP_MIME_TYPE,
      text: renderKnowledgeWidgetHtml({
        totalGraphNodes: stats.nodes,
        totalGraphEdges: stats.edges,
        recentItems,
      }),
    };
  }

  return {
    found: false,
    uri: cleanUri,
    mimeType: "text/plain",
    text: `Resource not found: ${cleanUri}`,
  };
}
