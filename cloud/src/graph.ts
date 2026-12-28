export type SqlValue = string | number | null | ArrayBuffer | Uint8Array;

export interface SqlExecutor {
  exec<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    ...params: SqlValue[]
  ): T[];
}

export type EvolutionStatus = "experiment" | "proven" | "retired" | string;
export type NodeState = "active" | "incubating" | "paused" | "archived" | string;

export interface GraphNode {
  id: string;
  title: string;
  state: NodeState;
  level: number;
  evolution_status: EvolutionStatus;
  what_works: string | null;
  failure_mode: string | null;
  next_atom: string | null;
  refs: string[];
  sessions_count: number;
  last_touched_at: string | null;
  created_at: string;
  updated_at: string;
  tags: string[];
}

export interface UpsertNodeInput {
  id: string;
  title: string;
  state?: NodeState;
  level?: number;
  evolution_status?: EvolutionStatus;
  what_works?: string | null;
  failure_mode?: string | null;
  next_atom?: string | null;
  refs?: string[];
  tags?: string[];
  sessions_count?: number;
  increment_sessions?: boolean;
  last_touched_at?: string | null;
  now?: Date;
}

export interface GraphEdge {
  source_id: string;
  target_id: string;
  relation: string;
  weight: number;
  created_at: string;
  valid_from?: string | null;
  valid_until?: string | null;
  superseded_at?: string | null;
}

interface RawEdgeRow extends Record<string, unknown>, GraphEdge {}
interface RawInteractionRow extends Record<string, unknown>, InteractionRecord {}

export interface LinkNodesOptions {
  valid_from?: string | null;
  valid_until?: string | null;
  supersedeExisting?: boolean;
}

export interface TraversalResult {
  node: GraphNode;
  depth: number;
  via_relation: string;
  from_node_id: string;
  weight: number;
}

export interface SensorReadingInput {
  source: string;
  available: boolean;
  updated_at?: string;
  stale_after_minutes: number;
  payload?: Record<string, unknown> | null;
}

export interface SensorReading {
  source: string;
  available: boolean;
  updated_at: string;
  stale_after_minutes: number;
  payload: Record<string, unknown> | null;
  is_fresh: boolean;
}

export interface InteractionRecord {
  id: number;
  kind: string;
  detail: string | null;
  created_at: string;
}

export const HUMAN_SIGNAL_KINDS = new Set([
  "human_signal",
  "human_message",
  "user_message",
  "probe_response",
  "manual_touch",
  "node_touch",
  "busy",
]);

interface RawNodeRow extends Record<string, unknown> {
  id: string;
  title: string;
  state: string;
  level: number;
  evolution_status: string;
  what_works: string | null;
  failure_mode: string | null;
  next_atom: string | null;
  refs_json: string | null;
  sessions_count: number;
  last_touched_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawSensorRow extends Record<string, unknown> {
  source: string;
  available: number;
  updated_at: string;
  stale_after_minutes: number;
  payload_json: string | null;
}

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase();
}

function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = normalizeTag(raw);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/[^a-zA-Z0-9_-]/g, ""))
    .filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((tok) => `"${tok}"*`).join(" OR ");
}

export class PropertyGraph {
  private ftsAvailable = true;

  constructor(private readonly sql: SqlExecutor) {}

  initSchema(): void {
    const statements = [
      `CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        state TEXT NOT NULL,
        level INTEGER DEFAULT 0,
        evolution_status TEXT DEFAULT 'experiment',
        what_works TEXT,
        failure_mode TEXT,
        next_atom TEXT,
        refs_json TEXT,
        sessions_count INTEGER DEFAULT 0,
        last_touched_at TEXT,
        created_at TEXT,
        updated_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS node_tags (
        node_id TEXT NOT NULL,
        tag TEXT NOT NULL,
        PRIMARY KEY(node_id, tag)
      )`,
      `CREATE TABLE IF NOT EXISTS edges (
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        relation TEXT NOT NULL,
        weight REAL DEFAULT 1.0,
        created_at TEXT,
        valid_from TEXT,
        valid_until TEXT,
        superseded_at TEXT,
        PRIMARY KEY(source_id, target_id, relation)
      )`,
      `CREATE TABLE IF NOT EXISTS sensor_readings (
        source TEXT PRIMARY KEY,
        available INTEGER NOT NULL,
        updated_at TEXT,
        stale_after_minutes INTEGER NOT NULL,
        payload_json TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS interaction_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        detail TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_node_tags_tag ON node_tags(tag)`,
      `CREATE INDEX IF NOT EXISTS idx_nodes_state ON nodes(state)`,
      `CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id)`,
      `CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id)`,
      `CREATE INDEX IF NOT EXISTS idx_interaction_kind_created ON interaction_log(kind, created_at)`,
    ];

    for (const stmt of statements) {
      this.sql.exec(stmt);
    }

    // Idempotent bi-temporal migration for existing DO databases
    this.ensureBiTemporalEdgeColumns();

    try {
      this.sql.exec(
        `CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(
          id UNINDEXED,
          title,
          what_works,
          failure_mode,
          next_atom,
          tags_text
        )`
      );
      this.ftsAvailable = true;
    } catch {
      this.ftsAvailable = false;
    }
  }

  private ensureBiTemporalEdgeColumns(): void {
    const cols = this.sql.exec<{ name: string }>(`PRAGMA table_info(edges)`);
    const existing = new Set(cols.map((c) => c.name));
    if (!existing.has("valid_from")) {
      this.sql.exec(`ALTER TABLE edges ADD COLUMN valid_from TEXT`);
    }
    if (!existing.has("valid_until")) {
      this.sql.exec(`ALTER TABLE edges ADD COLUMN valid_until TEXT`);
    }
    if (!existing.has("superseded_at")) {
      this.sql.exec(`ALTER TABLE edges ADD COLUMN superseded_at TEXT`);
    }
    this.sql.exec(
      `UPDATE edges SET valid_from = COALESCE(valid_from, created_at) WHERE valid_from IS NULL`
    );
  }

  listAllNodes(limit = 500): GraphNode[] {
    const rows = this.sql.exec<RawNodeRow>(
      `SELECT * FROM nodes ORDER BY updated_at DESC LIMIT ?`,
      limit
    );
    return this.hydrateNodes(rows);
  }

  getInteractionsSince(sinceIso: string | null, limit = 500): InteractionRecord[] {
    if (!sinceIso) {
      return this.sql.exec<RawInteractionRow>(
        `SELECT id, kind, detail, created_at FROM interaction_log ORDER BY created_at DESC LIMIT ?`,
        limit
      );
    }
    return this.sql.exec<RawInteractionRow>(
      `SELECT id, kind, detail, created_at
       FROM interaction_log
       WHERE created_at >= ?
       ORDER BY created_at DESC
       LIMIT ?`,
      sinceIso,
      limit
    );
  }

  upsertNode(input: UpsertNodeInput): GraphNode {
    const nowIso = (input.now ?? new Date()).toISOString();
    const existingRows = this.sql.exec<RawNodeRow>(
      `SELECT * FROM nodes WHERE id = ?`,
      input.id
    );
    const existing = existingRows[0] ?? null;

    const state = input.state ?? existing?.state ?? "incubating";
    const level = input.level ?? existing?.level ?? 0;
    const evolutionStatus =
      input.evolution_status ?? existing?.evolution_status ?? "experiment";
    const whatWorks =
      input.what_works !== undefined
        ? input.what_works
        : (existing?.what_works ?? null);
    const failureMode =
      input.failure_mode !== undefined
        ? input.failure_mode
        : (existing?.failure_mode ?? null);
    const nextAtom =
      input.next_atom !== undefined
        ? input.next_atom
        : (existing?.next_atom ?? null);
    const refsJson =
      input.refs !== undefined
        ? JSON.stringify(input.refs)
        : (existing?.refs_json ?? "[]");

    let sessionsCount = existing?.sessions_count ?? 0;
    if (input.sessions_count !== undefined) {
      sessionsCount = input.sessions_count;
    } else if (input.increment_sessions) {
      sessionsCount += 1;
    }

    const lastTouchedAt =
      input.last_touched_at !== undefined
        ? input.last_touched_at
        : (existing?.last_touched_at ?? nowIso);
    const createdAt = existing?.created_at ?? nowIso;

    if (existing) {
      this.sql.exec(
        `UPDATE nodes
         SET title = ?, state = ?, level = ?, evolution_status = ?,
             what_works = ?, failure_mode = ?, next_atom = ?, refs_json = ?,
             sessions_count = ?, last_touched_at = ?, updated_at = ?
         WHERE id = ?`,
        input.title,
        state,
        level,
        evolutionStatus,
        whatWorks,
        failureMode,
        nextAtom,
        refsJson,
        sessionsCount,
        lastTouchedAt,
        nowIso,
        input.id
      );
    } else {
      this.sql.exec(
        `INSERT INTO nodes (
          id, title, state, level, evolution_status,
          what_works, failure_mode, next_atom, refs_json,
          sessions_count, last_touched_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.id,
        input.title,
        state,
        level,
        evolutionStatus,
        whatWorks,
        failureMode,
        nextAtom,
        refsJson,
        sessionsCount,
        lastTouchedAt,
        createdAt,
        nowIso
      );
    }

    if (input.tags !== undefined) {
      const normalized = normalizeTags(input.tags);
      this.sql.exec(`DELETE FROM node_tags WHERE node_id = ?`, input.id);
      for (const tag of normalized) {
        this.sql.exec(
          `INSERT INTO node_tags (node_id, tag) VALUES (?, ?)`,
          input.id,
          tag
        );
      }
    }

    const node = this.getNode(input.id)!;
    this.syncFts(node);
    return node;
  }

  private syncFts(node: GraphNode): void {
    if (!this.ftsAvailable) return;
    try {
      this.sql.exec(`DELETE FROM nodes_fts WHERE id = ?`, node.id);
      this.sql.exec(
        `INSERT INTO nodes_fts (id, title, what_works, failure_mode, next_atom, tags_text)
         VALUES (?, ?, ?, ?, ?, ?)`,
        node.id,
        node.title,
        node.what_works ?? "",
        node.failure_mode ?? "",
        node.next_atom ?? "",
        node.tags.join(" ")
      );
    } catch {
      // Ignore if FTS5 is unavailable in the underlying SQLite build
    }
  }

  getNode(id: string): GraphNode | null {
    const rows = this.sql.exec<RawNodeRow>(
      `SELECT * FROM nodes WHERE id = ?`,
      id
    );
    const row = rows[0];
    if (!row) return null;
    return this.hydrateNodes([row])[0] ?? null;
  }

  touchNodeIfExists(
    id: string,
    options: { incrementSessions?: boolean; now?: Date } = {}
  ): GraphNode | null {
    const existingRows = this.sql.exec<RawNodeRow>(
      `SELECT * FROM nodes WHERE id = ?`,
      id
    );
    const existing = existingRows[0];
    if (!existing) return null;

    const nowIso = (options.now ?? new Date()).toISOString();
    const sessionsCount = options.incrementSessions
      ? existing.sessions_count + 1
      : existing.sessions_count;

    this.sql.exec(
      `UPDATE nodes
       SET last_touched_at = ?, updated_at = ?, sessions_count = ?
       WHERE id = ?`,
      nowIso,
      nowIso,
      sessionsCount,
      id
    );

    return this.getNode(id);
  }

  linkNodes(
    sourceId: string,
    targetId: string,
    relation: string,
    weight = 1.0,
    now = new Date(),
    options: LinkNodesOptions = {}
  ): GraphEdge {
    const createdAt = now.toISOString();
    const validFrom = options.valid_from ?? createdAt;
    const validUntil = options.valid_until ?? null;

    if (options.supersedeExisting) {
      this.sql.exec(
        `UPDATE edges
         SET valid_until = COALESCE(valid_until, ?),
             superseded_at = COALESCE(superseded_at, ?)
         WHERE source_id = ? AND relation = ? AND target_id != ?
           AND valid_until IS NULL AND superseded_at IS NULL`,
        createdAt,
        createdAt,
        sourceId,
        relation,
        targetId
      );
    }

    this.sql.exec(
      `INSERT INTO edges (source_id, target_id, relation, weight, created_at, valid_from, valid_until, superseded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(source_id, target_id, relation)
       DO UPDATE SET weight = excluded.weight,
                     valid_from = excluded.valid_from,
                     valid_until = excluded.valid_until,
                     superseded_at = NULL`,
      sourceId,
      targetId,
      relation,
      weight,
      createdAt,
      validFrom,
      validUntil
    );

    const rows = this.sql.exec<RawEdgeRow>(
      `SELECT source_id, target_id, relation, weight, created_at, valid_from, valid_until, superseded_at
       FROM edges
       WHERE source_id = ? AND target_id = ? AND relation = ?`,
      sourceId,
      targetId,
      relation
    );
    return rows[0];
  }

  supersedeEdge(
    sourceId: string,
    targetId: string,
    relation: string,
    now = new Date()
  ): GraphEdge | null {
    const nowIso = now.toISOString();
    this.sql.exec(
      `UPDATE edges
       SET valid_until = COALESCE(valid_until, ?),
           superseded_at = ?
       WHERE source_id = ? AND target_id = ? AND relation = ?`,
      nowIso,
      nowIso,
      sourceId,
      targetId,
      relation
    );
    const rows = this.sql.exec<RawEdgeRow>(
      `SELECT source_id, target_id, relation, weight, created_at, valid_from, valid_until, superseded_at
       FROM edges
       WHERE source_id = ? AND target_id = ? AND relation = ?`,
      sourceId,
      targetId,
      relation
    );
    return rows[0] ?? null;
  }

  queryByLens(
    tags: string[],
    states?: string[],
    options: { matchAll?: boolean; limit?: number } = {}
  ): GraphNode[] {
    const normalizedTags = normalizeTags(tags);
    const normalizedStates = (states ?? []).map((s) => s.trim()).filter(Boolean);
    const limit = options.limit ?? 50;

    if (normalizedTags.length === 0) {
      if (normalizedStates.length === 0) {
        const rows = this.sql.exec<RawNodeRow>(
          `SELECT * FROM nodes ORDER BY updated_at DESC LIMIT ?`,
          limit
        );
        return this.hydrateNodes(rows);
      }
      const statePlaceholders = normalizedStates.map(() => "?").join(", ");
      const rows = this.sql.exec<RawNodeRow>(
        `SELECT * FROM nodes
         WHERE state IN (${statePlaceholders})
         ORDER BY updated_at DESC
         LIMIT ?`,
        ...normalizedStates,
        limit
      );
      return this.hydrateNodes(rows);
    }

    const tagPlaceholders = normalizedTags.map(() => "?").join(", ");
    const params: SqlValue[] = [...normalizedTags];
    let stateClause = "";
    if (normalizedStates.length > 0) {
      const statePlaceholders = normalizedStates.map(() => "?").join(", ");
      stateClause = `AND n.state IN (${statePlaceholders})`;
      params.push(...normalizedStates);
    }

    let havingClause = "";
    if (options.matchAll) {
      havingClause = `HAVING COUNT(DISTINCT nt.tag) = ?`;
      params.push(normalizedTags.length);
    }

    params.push(limit);

    const rows = this.sql.exec<RawNodeRow>(
      `SELECT n.*
       FROM nodes n
       INNER JOIN node_tags nt ON nt.node_id = n.id
       WHERE nt.tag IN (${tagPlaceholders})
       ${stateClause}
       GROUP BY n.id
       ${havingClause}
       ORDER BY COUNT(DISTINCT nt.tag) DESC, n.updated_at DESC
       LIMIT ?`,
      ...params
    );

    return this.hydrateNodes(rows);
  }

  searchNodes(query: string, limit = 10): GraphNode[] {
    const ftsQuery = buildFtsQuery(query);
    if (!ftsQuery) return [];

    if (this.ftsAvailable) {
      try {
        const rows = this.sql.exec<RawNodeRow>(
          `SELECT n.*
           FROM nodes_fts f
           INNER JOIN nodes n ON n.id = f.id
           WHERE nodes_fts MATCH ?
           ORDER BY bm25(nodes_fts), n.updated_at DESC
           LIMIT ?`,
          ftsQuery,
          limit
        );
        return this.hydrateNodes(rows);
      } catch {
        // Fall back to LIKE search below
      }
    }

    const pattern = `%${query.trim()}%`;
    const rows = this.sql.exec<RawNodeRow>(
      `SELECT DISTINCT n.*
       FROM nodes n
       LEFT JOIN node_tags nt ON nt.node_id = n.id
       WHERE n.title LIKE ?
          OR n.what_works LIKE ?
          OR n.failure_mode LIKE ?
          OR n.next_atom LIKE ?
          OR nt.tag LIKE ?
       ORDER BY n.updated_at DESC
       LIMIT ?`,
      pattern,
      pattern,
      pattern,
      pattern,
      pattern,
      limit
    );
    return this.hydrateNodes(rows);
  }

  traverseNeighbors(
    startNodeId: string,
    maxDepth = 2,
    direction: "out" | "in" | "both" = "both",
    asOf?: string | null
  ): TraversalResult[] {
    if (maxDepth <= 0) return [];

    let edgeJoin = "";
    if (direction === "out") {
      edgeJoin = `e.source_id = t.node_id`;
    } else if (direction === "in") {
      edgeJoin = `e.target_id = t.node_id`;
    } else {
      edgeJoin = `(e.source_id = t.node_id OR e.target_id = t.node_id)`;
    }

    const temporalParams: SqlValue[] = [];
    let temporalFilter = `AND e.valid_until IS NULL AND e.superseded_at IS NULL`;
    if (asOf && asOf.trim()) {
      const asOfIso = asOf.trim();
      temporalFilter = `AND COALESCE(e.valid_from, e.created_at) <= ? AND (e.valid_until IS NULL OR e.valid_until > ?)`;
      temporalParams.push(asOfIso, asOfIso);
    }

    const nextNodeExpr =
      direction === "out"
        ? "e.target_id"
        : direction === "in"
          ? "e.source_id"
          : "CASE WHEN e.source_id = t.node_id THEN e.target_id ELSE e.source_id END";

    interface CteRow extends Record<string, unknown> {
      node_id: string;
      depth: number;
      via_relation: string;
      from_node_id: string;
      weight: number;
    }

    const cteRows = this.sql.exec<CteRow>(
      `WITH RECURSIVE walk(node_id, depth, via_relation, from_node_id, weight, visited) AS (
        SELECT ?, 0, '', '', 1.0, ',' || ? || ','
        UNION ALL
        SELECT
          ${nextNodeExpr} AS next_id,
          t.depth + 1,
          e.relation,
          t.node_id,
          e.weight,
          t.visited || ${nextNodeExpr} || ','
        FROM walk t
        INNER JOIN edges e ON ${edgeJoin}
        WHERE t.depth < ?
          ${temporalFilter}
          AND instr(t.visited, ',' || ${nextNodeExpr} || ',') = 0
      )
      SELECT node_id, depth, via_relation, from_node_id, weight
      FROM walk
      WHERE depth > 0
      ORDER BY depth ASC, weight DESC`,
      startNodeId,
      startNodeId,
      maxDepth,
      ...temporalParams
    );

    const bestByNode = new Map<string, CteRow>();
    for (const row of cteRows) {
      if (!bestByNode.has(row.node_id)) {
        bestByNode.set(row.node_id, row);
      }
    }

    const nodeIds = Array.from(bestByNode.keys());
    if (nodeIds.length === 0) return [];

    const placeholders = nodeIds.map(() => "?").join(", ");
    const rawNodes = this.sql.exec<RawNodeRow>(
      `SELECT * FROM nodes WHERE id IN (${placeholders})`,
      ...nodeIds
    );
    const hydrated = new Map(
      this.hydrateNodes(rawNodes).map((n) => [n.id, n])
    );

    const results: TraversalResult[] = [];
    for (const [nodeId, meta] of bestByNode.entries()) {
      const node = hydrated.get(nodeId);
      if (node) {
        results.push({
          node,
          depth: meta.depth,
          via_relation: meta.via_relation,
          from_node_id: meta.from_node_id,
          weight: meta.weight,
        });
      }
    }
    return results;
  }

  findStarvedNodes(limit = 5): GraphNode[] {
    const rows = this.sql.exec<RawNodeRow>(
      `SELECT *
       FROM nodes
       WHERE state IN ('active', 'incubating')
       ORDER BY COALESCE(last_touched_at, created_at) ASC, updated_at ASC
       LIMIT ?`,
      limit
    );
    return this.hydrateNodes(rows);
  }

  recordSensor(
    reading: SensorReadingInput,
    now = new Date()
  ): SensorReading {
    const updatedAt = reading.updated_at ?? now.toISOString();
    const payloadJson =
      reading.payload !== undefined ? JSON.stringify(reading.payload) : null;

    this.sql.exec(
      `INSERT INTO sensor_readings (source, available, updated_at, stale_after_minutes, payload_json)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(source) DO UPDATE SET
         available = excluded.available,
         updated_at = excluded.updated_at,
         stale_after_minutes = excluded.stale_after_minutes,
         payload_json = excluded.payload_json`,
      reading.source,
      reading.available ? 1 : 0,
      updatedAt,
      reading.stale_after_minutes,
      payloadJson
    );

    const all = this.getAllSensors(now);
    return all.find((s) => s.source === reading.source)!;
  }

  getAllSensors(now = new Date()): SensorReading[] {
    const rows = this.sql.exec<RawSensorRow>(
      `SELECT source, available, updated_at, stale_after_minutes, payload_json
       FROM sensor_readings
       ORDER BY source ASC`
    );

    const nowMs = now.getTime();
    return rows.map((row) => {
      const updatedMs = Date.parse(row.updated_at);
      const ageMinutes = Number.isFinite(updatedMs)
        ? (nowMs - updatedMs) / 60_000
        : Infinity;
      const isFresh =
        row.available === 1 &&
        ageMinutes >= -5 &&
        ageMinutes <= row.stale_after_minutes;

      return {
        source: row.source,
        available: row.available === 1,
        updated_at: row.updated_at,
        stale_after_minutes: row.stale_after_minutes,
        payload: safeJsonParse<Record<string, unknown> | null>(
          row.payload_json,
          null
        ),
        is_fresh: isFresh,
      };
    });
  }

  getFreshSensors(now = new Date()): SensorReading[] {
    return this.getAllSensors(now).filter((s) => s.is_fresh);
  }

  recordInteraction(
    kind: string,
    detail: string | null = null,
    now = new Date()
  ): InteractionRecord {
    const createdAt = now.toISOString();
    this.sql.exec(
      `INSERT INTO interaction_log (kind, detail, created_at) VALUES (?, ?, ?)`,
      kind,
      detail,
      createdAt
    );
    const rows = this.sql.exec<{
      id: number;
      kind: string;
      detail: string | null;
      created_at: string;
    }>(
      `SELECT id, kind, detail, created_at
       FROM interaction_log
       ORDER BY id DESC
       LIMIT 1`
    );
    return rows[0];
  }

  getLastInteractionAt(kinds?: string[]): string | null {
    if (!kinds || kinds.length === 0) {
      const rows = this.sql.exec<{ created_at: string }>(
        `SELECT created_at FROM interaction_log ORDER BY created_at DESC, id DESC LIMIT 1`
      );
      return rows[0]?.created_at ?? null;
    }

    const placeholders = kinds.map(() => "?").join(", ");
    const rows = this.sql.exec<{ created_at: string }>(
      `SELECT created_at FROM interaction_log
       WHERE kind IN (${placeholders})
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      ...kinds
    );
    return rows[0]?.created_at ?? null;
  }

  listRecentInteractions(limit = 40): InteractionRecord[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return this.sql.exec<RawInteractionRow>(
      `SELECT id, kind, detail, created_at
       FROM interaction_log
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      safeLimit
    );
  }

  exploreGraph(options: {
    q?: string;
    includeSuperseded?: boolean;
    limit?: number;
  } = {}): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 60)));
    const q = (options.q ?? "").trim();
    const nodes = q
      ? this.searchNodes(q, limit)
      : this.hydrateNodes(
          this.sql.exec<RawNodeRow>(
            `SELECT * FROM nodes ORDER BY COALESCE(last_touched_at, updated_at) DESC LIMIT ?`,
            limit
          )
        );
    const includeSuperseded = options.includeSuperseded !== false;
    const edges = includeSuperseded
      ? this.sql.exec<RawEdgeRow>(
          `SELECT source_id, target_id, relation, weight, created_at, valid_from, valid_until, superseded_at
           FROM edges
           ORDER BY created_at DESC
           LIMIT ?`,
          limit * 3
        )
      : this.sql.exec<RawEdgeRow>(
          `SELECT source_id, target_id, relation, weight, created_at, valid_from, valid_until, superseded_at
           FROM edges
           WHERE superseded_at IS NULL AND valid_until IS NULL
           ORDER BY created_at DESC
           LIMIT ?`,
          limit * 3
        );
    return { nodes, edges };
  }

  getHoursSinceLastHumanSignal(now = new Date()): number | null {
    const kinds = Array.from(HUMAN_SIGNAL_KINDS);
    const lastIso = this.getLastInteractionAt(kinds);
    if (!lastIso) return null;
    const lastMs = Date.parse(lastIso);
    if (!Number.isFinite(lastMs)) return null;
    return Math.max(0, (now.getTime() - lastMs) / 3_600_000);
  }

  private hydrateNodes(rows: RawNodeRow[]): GraphNode[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => "?").join(", ");
    const tagRows = this.sql.exec<{ node_id: string; tag: string }>(
      `SELECT node_id, tag FROM node_tags WHERE node_id IN (${placeholders}) ORDER BY tag ASC`,
      ...ids
    );
    const tagsByNode = new Map<string, string[]>();
    for (const tr of tagRows) {
      const list = tagsByNode.get(tr.node_id) ?? [];
      list.push(tr.tag);
      tagsByNode.set(tr.node_id, list);
    }

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      state: r.state,
      level: r.level,
      evolution_status: r.evolution_status,
      what_works: r.what_works,
      failure_mode: r.failure_mode,
      next_atom: r.next_atom,
      refs: safeJsonParse<string[]>(r.refs_json, []),
      sessions_count: r.sessions_count,
      last_touched_at: r.last_touched_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
      tags: tagsByNode.get(r.id) ?? [],
    }));
  }
}
