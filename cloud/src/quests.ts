import type { PropertyGraph, SqlExecutor } from "./graph.js";
import type { WorkspaceAdapter } from "./workspace.js";
import type { LlmRouter, QuotaSnapshot } from "./llm_router.js";
import { escapeHtml, markdownToTelegramHtml, type TelegramInlineKeyboard } from "./telegram.js";

export type QuestKind =
  | "deep_research"
  | "study_prep"
  | "micro_app"
  | "repo_audit"
  | "experiment";

export type QuestStatus = "queued" | "active" | "paused" | "completed";

export type QuestRecord = {
  id: string;
  slug: string;
  title: string;
  kind: QuestKind;
  goal: string;
  status: QuestStatus;
  priority: number;
  target_node_id: string | null;
  runs_count: number;
  last_artifact_path: string | null;
  last_summary: string | null;
  last_critique_score: number | null;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
};

export type QuestRunRecord = {
  id: string;
  quest_id: string;
  provider_id: string | null;
  model: string | null;
  tokens_used: number;
  artifact_path: string | null;
  summary: string | null;
  critique_score: number | null;
  status: "completed" | "skipped" | "failed";
  created_at: string;
};

export interface UpsertQuestInput {
  slug: string;
  title: string;
  kind: QuestKind;
  goal: string;
  status?: QuestStatus;
  priority?: number;
  target_node_id?: string | null;
}

export interface QuestStepResult {
  ok: boolean;
  dryRun: boolean;
  skipped?: boolean;
  reason?: string;
  quest?: QuestRecord;
  run?: QuestRunRecord;
  artifactPath?: string;
  providerId?: string;
  model?: string;
  tokensUsed?: number;
  summary?: string;
  critiqueScore?: number | null;
}

const MIN_QUEST_SPACING_MS = 45 * 60_000;

export const STARTER_QUESTS: UpsertQuestInput[] = [
  {
    slug: "iitm-endterm-pyq-sprint",
    title: "IITM BS End-Term PYQ Sprint",
    kind: "study_prep",
    priority: 9,
    target_node_id: "iitm-cn",
    goal: "Synthesize high-yield PYQ patterns and active-recall drills for the Jan 10, 2027 IITM BS End-Term exams (Computer Networks, Computer Systems Design, BDBN).",
  },
  {
    slug: "nandan-kanan-launch-audit",
    title: "Nandan Kanan Homestay Launch Audit",
    kind: "repo_audit",
    priority: 8,
    target_node_id: "nandan-kanan-homestay",
    goal: "Produce UX, performance, mobile-first SEO, and copy refinement recommendations for Nandan Kanan Homestay Website v1.",
  },
  {
    slug: "fabric-pipe-sync-architecture",
    title: "FabricPipe Sync Architecture Spec",
    kind: "deep_research",
    priority: 7,
    target_node_id: "fabric-pipe",
    goal: "Design the bi-directional NewPipe <-> Fabric OS sync schema, conflict resolution, and ambient mood sensor contract.",
  },
  {
    slug: "jlpt-n3-daily-immersion-kit",
    title: "JLPT N3 Daily Immersion Kit",
    kind: "study_prep",
    priority: 6,
    target_node_id: "jlpt-n3",
    goal: "Build spaced-repetition JLPT N3 grammar contrast sheets and anime listening extraction drills.",
  },
];

function slugify(raw: string): string {
  return (
    raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "quest"
  );
}

function makeId(prefix: string, now: Date): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${now.getTime().toString(36)}_${rand}`;
}

export function extractCritiqueScore(markdown: string): number | null {
  const m =
    markdown.match(/self[- ]?critique(?:\s*score)?\s*[:\-–]\s*\*?\*?(\d{1,2})\s*(?:\/\s*10)?/i) ??
    markdown.match(/\bscore\s*[:\-–]\s*\*?\*?(\d{1,2})\s*\/\s*10/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 1 || n > 10) return null;
  return n;
}

export function extractSummaryLine(markdown: string): string {
  const lines = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#") && !l.startsWith("---"));
  const summaryHeaderIdx = lines.findIndex((l) => /summary/i.test(l) && l.length < 40);
  const candidate =
    summaryHeaderIdx >= 0 && lines[summaryHeaderIdx + 1]
      ? lines[summaryHeaderIdx + 1]
      : lines[0] ?? "Completed autonomous quest iteration.";
  return candidate.replace(/^\*+|\*+$/g, "").replace(/^[-*]\s+/, "").slice(0, 220);
}

export class QuestEngine {
  constructor(
    private readonly sql: SqlExecutor,
    private readonly workspace: WorkspaceAdapter,
    private readonly router: LlmRouter,
    private readonly graph?: PropertyGraph
  ) {}

  initSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS autonomous_quests (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        goal TEXT NOT NULL,
        status TEXT NOT NULL,
        priority INTEGER DEFAULT 5,
        target_node_id TEXT,
        runs_count INTEGER DEFAULT 0,
        last_artifact_path TEXT,
        last_summary TEXT,
        last_critique_score INTEGER,
        last_run_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS quest_runs (
        id TEXT PRIMARY KEY,
        quest_id TEXT NOT NULL,
        provider_id TEXT,
        model TEXT,
        tokens_used INTEGER DEFAULT 0,
        artifact_path TEXT,
        summary TEXT,
        critique_score INTEGER,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  ensureStarterQuests(now = new Date()): number {
    const countRow = this.sql.exec<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM autonomous_quests`
    )[0];
    if ((countRow?.cnt ?? 0) > 0) return 0;

    let seeded = 0;
    for (const q of STARTER_QUESTS) {
      this.upsertQuest(q, now);
      seeded += 1;
    }
    return seeded;
  }

  listQuests(limit = 50): QuestRecord[] {
    return this.sql.exec<QuestRecord>(
      `SELECT * FROM autonomous_quests
       ORDER BY
         CASE status
           WHEN 'active' THEN 0
           WHEN 'queued' THEN 1
           WHEN 'paused' THEN 2
           ELSE 3
         END,
         priority DESC,
         updated_at DESC
       LIMIT ?`,
      limit
    );
  }

  getQuestBySlug(slug: string): QuestRecord | null {
    return (
      this.sql.exec<QuestRecord>(
        `SELECT * FROM autonomous_quests WHERE slug = ?`,
        slugify(slug)
      )[0] ?? null
    );
  }

  getQuestById(id: string): QuestRecord | null {
    return (
      this.sql.exec<QuestRecord>(
        `SELECT * FROM autonomous_quests WHERE id = ?`,
        id
      )[0] ?? null
    );
  }

  listRecentRuns(limit = 20): QuestRunRecord[] {
    return this.sql.exec<QuestRunRecord>(
      `SELECT * FROM quest_runs ORDER BY created_at DESC LIMIT ?`,
      limit
    );
  }

  listRunsSince(sinceIso: string | null, limit = 20): QuestRunRecord[] {
    if (!sinceIso) {
      return this.sql.exec<QuestRunRecord>(
        `SELECT * FROM quest_runs WHERE status = 'completed' ORDER BY created_at DESC LIMIT ?`,
        limit
      );
    }
    return this.sql.exec<QuestRunRecord>(
      `SELECT * FROM quest_runs
       WHERE status = 'completed' AND created_at > ?
       ORDER BY created_at DESC
       LIMIT ?`,
      sinceIso,
      limit
    );
  }

  countRunsToday(now = new Date()): number {
    const dayPrefix = now.toISOString().slice(0, 10);
    const row = this.sql.exec<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM quest_runs
       WHERE status = 'completed' AND created_at >= ?`,
      `${dayPrefix}T00:00:00.000Z`
    )[0];
    return row?.cnt ?? 0;
  }

  upsertQuest(input: UpsertQuestInput, now = new Date()): QuestRecord {
    const slug = slugify(input.slug);
    const existing = this.getQuestBySlug(slug);
    const nowIso = now.toISOString();
    const priority = Math.max(1, Math.min(10, Math.round(input.priority ?? 5)));
    const status: QuestStatus = input.status ?? existing?.status ?? "queued";

    if (!existing) {
      const id = makeId("qst", now);
      this.sql.exec(
        `INSERT INTO autonomous_quests (
          id, slug, title, kind, goal, status, priority, target_node_id,
          runs_count, last_artifact_path, last_summary, last_critique_score,
          last_run_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, NULL, ?, ?)`,
        id,
        slug,
        input.title.trim(),
        input.kind,
        input.goal.trim(),
        status,
        priority,
        input.target_node_id ?? null,
        nowIso,
        nowIso
      );
      return this.getQuestById(id)!;
    }

    this.sql.exec(
      `UPDATE autonomous_quests
       SET title = ?, kind = ?, goal = ?, status = ?, priority = ?,
           target_node_id = ?, updated_at = ?
       WHERE id = ?`,
      input.title.trim(),
      input.kind,
      input.goal.trim(),
      status,
      priority,
      input.target_node_id ?? existing.target_node_id,
      nowIso,
      existing.id
    );
    return this.getQuestById(existing.id)!;
  }

  setQuestStatus(slug: string, status: QuestStatus, now = new Date()): QuestRecord | null {
    const existing = this.getQuestBySlug(slug);
    if (!existing) return null;
    this.sql.exec(
      `UPDATE autonomous_quests SET status = ?, updated_at = ? WHERE id = ?`,
      status,
      now.toISOString(),
      existing.id
    );
    return this.getQuestById(existing.id);
  }

  boostQuestPriority(slug: string, now = new Date()): QuestRecord | null {
    const existing = this.getQuestBySlug(slug);
    if (!existing) return null;
    const nextPriority = Math.min(10, existing.priority + 1);
    this.sql.exec(
      `UPDATE autonomous_quests
       SET priority = ?, status = 'active', updated_at = ?
       WHERE id = ?`,
      nextPriority,
      now.toISOString(),
      existing.id
    );
    return this.getQuestById(existing.id);
  }

  rotateToNextQuest(slug: string, now = new Date()): QuestRecord | null {
    const current = this.getQuestBySlug(slug);
    if (current) {
      this.sql.exec(
        `UPDATE autonomous_quests
         SET status = 'queued', priority = ?, updated_at = ?
         WHERE id = ?`,
        Math.max(1, current.priority - 1),
        now.toISOString(),
        current.id
      );
    }
    const candidates = this.sql.exec<QuestRecord>(
      `SELECT * FROM autonomous_quests
       WHERE status IN ('queued', 'active') AND slug != ?
       ORDER BY priority DESC, COALESCE(last_run_at, '') ASC
       LIMIT 1`,
      slugify(slug)
    );
    if (!candidates[0]) return current;
    return this.setQuestStatus(candidates[0].slug, "active", now);
  }

  selectNextQuest(options: { questId?: string; now?: Date; force?: boolean } = {}): QuestRecord | null {
    const now = options.now ?? new Date();
    if (options.questId) {
      return this.getQuestById(options.questId) ?? this.getQuestBySlug(options.questId);
    }

    const candidates = this.sql.exec<QuestRecord>(
      `SELECT * FROM autonomous_quests
       WHERE status IN ('active', 'queued')
       ORDER BY
         CASE status WHEN 'active' THEN 0 ELSE 1 END,
         priority DESC,
         COALESCE(last_run_at, '') ASC
       LIMIT 10`
    );

    for (const q of candidates) {
      if (options.force || !q.last_run_at) return q;
      const lastMs = Date.parse(q.last_run_at);
      if (!Number.isFinite(lastMs) || now.getTime() - lastMs >= MIN_QUEST_SPACING_MS) {
        return q;
      }
    }
    return null;
  }

  async readArtifact(slug: string): Promise<string> {
    const path = `/quests/${slugify(slug)}.md`;
    return await this.workspace.readFile(path);
  }

  async runNextQuestStep(options: {
    questId?: string;
    dryRun?: boolean;
    force?: boolean;
    now?: Date;
    fetcher?: typeof fetch;
  } = {}): Promise<QuestStepResult> {
    const now = options.now ?? new Date();
    const dryRun = options.dryRun === true;

    this.ensureStarterQuests(now);
    const quest = this.selectNextQuest({
      questId: options.questId,
      now,
      force: options.force ?? dryRun,
    });

    if (!quest) {
      return {
        ok: true,
        dryRun,
        skipped: true,
        reason: "No eligible queued/active quest outside the 45-minute spacing window",
      };
    }

    const artifactPath = `/quests/${quest.slug}.md`;
    let existingArtifact = "";
    try {
      if (await this.workspace.fileExists(artifactPath)) {
        existingArtifact = await this.workspace.readFile(artifactPath);
      }
    } catch {
      existingArtifact = "";
    }

    if (dryRun) {
      const snapshot = this.router.getQuotaSnapshot(now);
      const eligibleProvider = snapshot.providers.find((p) => p.backgroundHeadroomOpen);
      return {
        ok: true,
        dryRun: true,
        skipped: !eligibleProvider,
        reason: eligibleProvider
          ? `Would run '${quest.slug}' via ${eligibleProvider.providerId}`
          : "No background provider currently has headroom under the 80% cap",
        quest,
        artifactPath,
        providerId: eligibleProvider?.providerId,
        model: eligibleProvider?.model,
        summary: quest.last_summary ?? quest.goal,
      };
    }

    const systemPrompt = [
      "You are Fabric OS Digital Twin executing one autonomous background research/engineering step.",
      "Output crisp, anti-slop Markdown with concrete deliverables only — zero fluff, zero motivational filler.",
      "Required sections: ## Summary, ## Concrete Deliverable, ## Next 5-Minute Operator Action, ## Self-Critique (include 'Score: X/10').",
    ].join(" ");

    const tailContext = existingArtifact
      ? `\n\nPrevious artifact tail (build forward, do not repeat):\n${existingArtifact.slice(-1400)}`
      : "";

    // Active Memory Pre-Turn Retrieval: ground every autonomous quest step in live graph + dream log
    const memorySections: string[] = [];
    if (this.graph) {
      try {
        const matchedNodes = this.graph.searchNodes(`${quest.title} ${quest.kind}`, 5);
        if (matchedNodes.length > 0) {
          const lines = matchedNodes.map(
            (n) =>
              `- [${n.state}] ${n.title} (${n.id}): ${n.next_atom || n.tags.slice(0, 4).join(", ")}`
          );
          memorySections.push(`Relevant Graph Nodes:\n${lines.join("\n")}`);
        }
      } catch {
        // Non-fatal if graph FTS query fails
      }
    }
    try {
      if (await this.workspace.fileExists("/memory/dream-latest.md")) {
        const dreamText = await this.workspace.readFile("/memory/dream-latest.md");
        const excerpt = dreamText.trim().slice(0, 600);
        if (excerpt) {
          memorySections.push(`Latest Dream Consolidation Excerpt:\n${excerpt}`);
        }
      }
    } catch {
      // Non-fatal if dream log absent
    }
    const activeMemoryBlock =
      memorySections.length > 0
        ? `\n\nActive Memory Context:\n${memorySections.join("\n\n")}`
        : "";

    const prompt = [
      `Quest: ${quest.title} (${quest.kind}, priority ${quest.priority}/10)`,
      `Goal: ${quest.goal}`,
      quest.target_node_id ? `Target Graph Node: ${quest.target_node_id}` : "",
      `Run #${quest.runs_count + 1} at ${now.toISOString()}`,
      activeMemoryBlock,
      tailContext,
    ]
      .filter(Boolean)
      .join("\n");

    const llmRes = await this.router.generateWithWaterfall({
      prompt,
      systemPrompt,
      mode: "background",
      maxOutputTokens: 1200,
      fetcher: options.fetcher,
      now,
    });

    if (!llmRes.ok) {
      const runId = makeId("qrun", now);
      this.sql.exec(
        `INSERT INTO quest_runs (
          id, quest_id, provider_id, model, tokens_used, artifact_path,
          summary, critique_score, status, created_at
        ) VALUES (?, ?, NULL, NULL, 0, ?, ?, NULL, 'skipped', ?)`,
        runId,
        quest.id,
        artifactPath,
        llmRes.error?.slice(0, 220) ?? "No eligible provider",
        now.toISOString()
      );
      return {
        ok: false,
        dryRun: false,
        skipped: true,
        reason: llmRes.error,
        quest,
        artifactPath,
      };
    }

    const summary = extractSummaryLine(llmRes.text);
    const critiqueScore = extractCritiqueScore(llmRes.text);
    const dateStamp = now.toISOString();
    const header = existingArtifact
      ? `${existingArtifact.trimEnd()}\n\n---\n\n`
      : `# ${quest.title}\n\n- Slug: \`${quest.slug}\`\n- Kind: \`${quest.kind}\`\n- Goal: ${quest.goal}\n\n---\n\n`;
    const section = [
      `### Run #${quest.runs_count + 1} — ${dateStamp}`,
      `_Provider: \`${llmRes.providerId}\` (\`${llmRes.model}\`) · ~${llmRes.estimatedTokens} tokens${
        critiqueScore ? ` · Critique: ${critiqueScore}/10` : ""
      }_`,
      "",
      llmRes.text.trim(),
      "",
    ].join("\n");

    await this.workspace.mkdir("/quests", { recursive: true });
    await this.workspace.writeFile(artifactPath, header + section);

    const runId = makeId("qrun", now);
    this.sql.exec(
      `INSERT INTO quest_runs (
        id, quest_id, provider_id, model, tokens_used, artifact_path,
        summary, critique_score, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`,
      runId,
      quest.id,
      llmRes.providerId ?? null,
      llmRes.model ?? null,
      llmRes.estimatedTokens,
      artifactPath,
      summary,
      critiqueScore,
      dateStamp
    );

    this.sql.exec(
      `UPDATE autonomous_quests
       SET status = CASE WHEN status = 'queued' THEN 'active' ELSE status END,
           runs_count = runs_count + 1,
           last_artifact_path = ?,
           last_summary = ?,
           last_critique_score = ?,
           last_run_at = ?,
           updated_at = ?
       WHERE id = ?`,
      artifactPath,
      summary,
      critiqueScore,
      dateStamp,
      dateStamp,
      quest.id
    );

    const updatedQuest = this.getQuestById(quest.id)!;
    const run = this.sql.exec<QuestRunRecord>(
      `SELECT * FROM quest_runs WHERE id = ?`,
      runId
    )[0]!;

    return {
      ok: true,
      dryRun: false,
      quest: updatedQuest,
      run,
      artifactPath,
      providerId: llmRes.providerId,
      model: llmRes.model,
      tokensUsed: llmRes.estimatedTokens,
      summary,
      critiqueScore,
    };
  }
}

export function buildNightShiftPromptCard(params: {
  quests: QuestRecord[];
  freshSensors: Array<{ source: string; payload?: unknown }>;
  quotaSnapshot: QuotaSnapshot;
  publicBaseUrl?: string;
}): { html: string; inlineKeyboard: TelegramInlineKeyboard; spokenText: string } {
  const top = params.quests
    .filter((q) => q.status === "active" || q.status === "queued")
    .slice(0, 2);

  const sensorLabels = params.freshSensors.map((s) => s.source).slice(0, 4);
  const sensorLine =
    sensorLabels.length > 0
      ? `Fresh signals: <code>${escapeHtml(sensorLabels.join(", "))}</code>`
      : "No fresh sensors yet today.";

  const questLines =
    top.length > 0
      ? top.map(
          (q, idx) =>
            `${idx + 1}. <b>${escapeHtml(q.title)}</b> (P${q.priority})\n   ${markdownToTelegramHtml(
              q.goal
            )}`
        )
      : ["<i>No active/queued quests found yet.</i>"];

  const html = [
    `<b>Night-Shift Handoff</b> · <code>${params.quotaSnapshot.aggregateBurnPct}% quota used</code>`,
    `<blockquote>${sensorLine} — Ready for tonight's autonomous runs before 08:00 IST.</blockquote>`,
    ...questLines,
  ].join("\n\n");

  const spokenQuests =
    top.length > 0
      ? top.map((q) => q.title).join(", and ")
      : "no active quests queued yet";
  const spokenText =
    `Good evening, Palash. For tonight's autonomous run, ${params.quotaSnapshot.aggregateBurnPct} percent of daily quota is used. ` +
    `I am ready to work on ${spokenQuests}.`;

  const baseUrl = (params.publicBaseUrl || "https://fabric-hq.vercel.app").replace(/\/+$/, "");
  const inlineKeyboard: TelegramInlineKeyboard = {
    inline_keyboard: [
      [
        {
          text: "✅ Approve Night Shift",
          callback_data: "twin:night:approve",
          style: "success",
        },
        {
          text: "🔄 Swap Quest",
          callback_data: "twin:night:swap",
          style: "primary",
        },
      ],
      [
        {
          text: "✍️ Custom Task",
          callback_data: "twin:night:custom",
        },
        {
          text: "🌙 Rest Tonight",
          callback_data: "twin:night:rest",
        },
      ],
      [
        {
          text: "📖 Open in Fabric HQ",
          url: `${baseUrl}/dashboard#twin`,
        },
      ],
    ],
  };

  return { html, inlineKeyboard, spokenText };
}

export function buildMorningTwinReportCard(params: {
  runs: QuestRunRecord[];
  questsById: Map<string, QuestRecord>;
  quotaSnapshot: QuotaSnapshot;
  idleReason?: string;
  publicBaseUrl?: string;
}): {
  html: string;
  inlineKeyboard: TelegramInlineKeyboard;
  primarySlug: string;
  spokenText: string;
} {
  const baseUrl = (params.publicBaseUrl || "https://fabric-hq.vercel.app").replace(/\/+$/, "");
  if (params.runs.length === 0) {
    const reasonText =
      params.idleReason || "No eligible quest ran overnight (quota cap, rest mode, or spacing gate).";
    const html = [
      `<b>Overnight Digital Twin Report</b>`,
      `<blockquote>0 overnight runs · Daily Quota Burn: <b>${params.quotaSnapshot.aggregateBurnPct}%</b></blockquote>`,
      markdownToTelegramHtml(reasonText),
    ].join("\n\n");
    const spokenText = `Good morning, Palash. Overnight your Digital Twin recorded zero runs. ${reasonText}`;
    const inlineKeyboard: TelegramInlineKeyboard = {
      inline_keyboard: [
        [
          {
            text: "⚡ Run 1 Step Now",
            callback_data: "twin:run:now",
            style: "primary",
          },
        ],
        [
          {
            text: "📖 Open in Fabric HQ",
            url: `${baseUrl}/dashboard#twin`,
          },
        ],
      ],
    };
    return { html, inlineKeyboard, primarySlug: "none", spokenText };
  }

  const lines = params.runs.slice(0, 5).map((r) => {
    const q = params.questsById.get(r.quest_id);
    const title = escapeHtml(q?.title ?? r.quest_id);
    const score = r.critique_score ? ` (${r.critique_score}/10)` : "";
    const sum = markdownToTelegramHtml(r.summary ?? "Updated artifact");
    return `• <b>${title}</b>${score}\n${sum}`;
  });

  const primaryQuest = params.questsById.get(params.runs[0].quest_id);
  const primarySlug = (primaryQuest?.slug ?? "iitm-endterm-pyq-sprint").slice(0, 32);

  const html = [
    `<b>Overnight Digital Twin Report</b>`,
    `<blockquote>Completed ${params.runs.length} autonomous step(s) · Daily Quota Burn: <b>${params.quotaSnapshot.aggregateBurnPct}%</b> (target ${params.quotaSnapshot.targetBurnPct}%)</blockquote>`,
    ...lines,
  ].join("\n\n");

  const firstSummary = params.runs[0].summary ?? "artifact updated";
  const spokenText =
    `Good morning, Palash. Overnight your Digital Twin completed ${params.runs.length} autonomous step${
      params.runs.length === 1 ? "" : "s"
    }. Top highlight: ${primaryQuest?.title ?? "your active quest"}. ${firstSummary}`;

  const inlineKeyboard: TelegramInlineKeyboard = {
    inline_keyboard: [
      [
        {
          text: "👍 Useful",
          callback_data: `twin:fb:useful:${primarySlug}`,
          style: "success",
        },
        {
          text: "🔍 Go Deeper",
          callback_data: `twin:fb:deeper:${primarySlug}`,
          style: "primary",
        },
        {
          text: "↪️ Pivot",
          callback_data: `twin:fb:pivot:${primarySlug}`,
        },
      ],
      [
        {
          text: "🚀 Keep Pushing",
          callback_data: `cp:quest:push:${primarySlug}`,
        },
        {
          text: "⏸️ Pause",
          callback_data: `cp:quest:pause:${primarySlug}`,
        },
      ],
      [
        {
          text: "📖 Open in Fabric HQ",
          url: `${baseUrl}/dashboard#twin`,
        },
      ],
    ],
  };

  return { html, inlineKeyboard, primarySlug, spokenText };
}
