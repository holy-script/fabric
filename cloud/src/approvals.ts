import type { SqlExecutor, SqlValue } from "./graph.js";

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "executed"
  | "failed";

export interface ApprovalRecord {
  id: string;
  action_type: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  created_at: string;
  decided_at: string | null;
  executed_at: string | null;
  decided_by: string | null;
  result: unknown;
  error: string | null;
}

interface RawApprovalRow extends Record<string, unknown> {
  id: string;
  action_type: string;
  title: string;
  summary: string;
  payload_json: string;
  status: string;
  created_at: string;
  decided_at: string | null;
  executed_at: string | null;
  decided_by: string | null;
  result_json: string | null;
  error: string | null;
}

export interface RequestApprovalInput {
  id?: string;
  actionType: string;
  title: string;
  summary: string;
  payload?: Record<string, unknown>;
  now?: Date;
}

export type ApprovalActionHandler = (
  record: ApprovalRecord
) => Promise<unknown> | unknown;

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function generateApprovalId(now: Date): string {
  const ts = now.getTime().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `apr_${ts}_${rand}`;
}

export class ApprovalQueue {
  private readonly handlers = new Map<string, ApprovalActionHandler>();

  constructor(private readonly sql: SqlExecutor) {}

  initSchema(): void {
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS pending_approvals (
        id TEXT PRIMARY KEY,
        action_type TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        decided_at TEXT,
        executed_at TEXT,
        decided_by TEXT,
        result_json TEXT,
        error TEXT
      )`
    );
    this.sql.exec(
      `CREATE INDEX IF NOT EXISTS idx_approvals_status_created ON pending_approvals(status, created_at DESC)`
    );
  }

  registerHandler(actionType: string, handler: ApprovalActionHandler): void {
    this.handlers.set(actionType, handler);
  }

  private hydrate(row: RawApprovalRow): ApprovalRecord {
    return {
      id: row.id,
      action_type: row.action_type,
      title: row.title,
      summary: row.summary,
      payload: safeJsonParse<Record<string, unknown>>(row.payload_json, {}),
      status: row.status as ApprovalStatus,
      created_at: row.created_at,
      decided_at: row.decided_at,
      executed_at: row.executed_at,
      decided_by: row.decided_by,
      result: row.result_json ? safeJsonParse<unknown>(row.result_json, null) : null,
      error: row.error,
    };
  }

  getApproval(id: string): ApprovalRecord | null {
    const rows = this.sql.exec<RawApprovalRow>(
      `SELECT * FROM pending_approvals WHERE id = ?`,
      id
    );
    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  listApprovals(status?: ApprovalStatus, limit = 50): ApprovalRecord[] {
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 200) : 50;
    if (status) {
      const rows = this.sql.exec<RawApprovalRow>(
        `SELECT * FROM pending_approvals WHERE status = ? ORDER BY created_at DESC LIMIT ?`,
        status,
        safeLimit
      );
      return rows.map((r) => this.hydrate(r));
    }
    const rows = this.sql.exec<RawApprovalRow>(
      `SELECT * FROM pending_approvals ORDER BY created_at DESC LIMIT ?`,
      safeLimit
    );
    return rows.map((r) => this.hydrate(r));
  }

  countPending(): number {
    const rows = this.sql.exec<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM pending_approvals WHERE status = 'pending'`
    );
    return Number(rows[0]?.cnt ?? 0);
  }

  requestApproval(input: RequestApprovalInput): ApprovalRecord {
    const now = input.now ?? new Date();
    const id = (input.id ?? generateApprovalId(now)).replace(/[^a-zA-Z0-9_-]/g, "");
    const createdAt = now.toISOString();
    const payloadJson = JSON.stringify(input.payload ?? {});

    this.sql.exec(
      `INSERT INTO pending_approvals (
        id, action_type, title, summary, payload_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
      id,
      input.actionType,
      input.title,
      input.summary,
      payloadJson,
      createdAt
    );

    return this.getApproval(id)!;
  }

  async approveExecution(
    id: string,
    decidedBy = "operator",
    options: { now?: Date } = {}
  ): Promise<ApprovalRecord> {
    const existing = this.getApproval(id);
    if (!existing) {
      throw new Error(`Approval '${id}' not found`);
    }
    if (existing.status !== "pending") {
      throw new Error(
        `Approval '${id}' is already '${existing.status}' and cannot be approved`
      );
    }

    const now = options.now ?? new Date();
    const decidedAt = now.toISOString();

    this.sql.exec(
      `UPDATE pending_approvals
       SET status = 'approved', decided_at = ?, decided_by = ?
       WHERE id = ?`,
      decidedAt,
      decidedBy,
      id
    );

    const approved = this.getApproval(id)!;
    const handler = this.handlers.get(approved.action_type);

    if (!handler) {
      const errorMsg = `No execution handler registered for action_type '${approved.action_type}'`;
      this.sql.exec(
        `UPDATE pending_approvals
         SET status = 'failed', executed_at = ?, error = ?
         WHERE id = ?`,
        now.toISOString(),
        errorMsg,
        id
      );
      return this.getApproval(id)!;
    }

    try {
      const result = await handler(approved);
      const executedAt = new Date().toISOString();
      this.sql.exec(
        `UPDATE pending_approvals
         SET status = 'executed', executed_at = ?, result_json = ?, error = NULL
         WHERE id = ?`,
        executedAt,
        JSON.stringify(result ?? { ok: true }),
        id
      );
      return this.getApproval(id)!;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.sql.exec(
        `UPDATE pending_approvals
         SET status = 'failed', executed_at = ?, error = ?
         WHERE id = ?`,
        new Date().toISOString(),
        errorMsg,
        id
      );
      return this.getApproval(id)!;
    }
  }

  rejectExecution(
    id: string,
    reason?: string,
    options: { decidedBy?: string; now?: Date } = {}
  ): ApprovalRecord {
    const existing = this.getApproval(id);
    if (!existing) {
      throw new Error(`Approval '${id}' not found`);
    }
    if (existing.status !== "pending") {
      throw new Error(
        `Approval '${id}' is already '${existing.status}' and cannot be rejected`
      );
    }

    const decidedAt = (options.now ?? new Date()).toISOString();
    const decidedBy = options.decidedBy ?? "operator";
    const params: SqlValue[] = [
      decidedAt,
      decidedBy,
      reason ? reason.trim() : null,
      id,
    ];

    this.sql.exec(
      `UPDATE pending_approvals
       SET status = 'rejected', decided_at = ?, decided_by = ?, error = ?
       WHERE id = ?`,
      ...params
    );
    return this.getApproval(id)!;
  }
}
