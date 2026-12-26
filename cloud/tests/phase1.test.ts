import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { PropertyGraph, type SqlExecutor, type SqlValue } from "../src/graph.js";
import {
  CloudflareWorkspaceAdapter,
  type ComputerWorkspaceLike,
  type R2BucketLike,
} from "../src/workspace.js";
import { executeSandboxedCode, type DynamicWorkerLoaderLike } from "../src/codemode.js";
import { ApprovalQueue } from "../src/approvals.js";
import { buildApprovalCardHtml, buildApprovalInlineKeyboard } from "../src/telegram.js";
import { DREAM_JOURNAL_PATH, runDreamConsolidation } from "../src/dream.js";
import { CURATOR_LOG_PATH, SkillStore } from "../src/skills.js";
import { planWithApprovalHarness } from "../src/think.js";

function createTestSql(): { db: Database; sql: SqlExecutor } {
  const db = new Database(":memory:");
  const sql: SqlExecutor = {
    exec<T extends Record<string, unknown>>(
      query: string,
      ...params: SqlValue[]
    ): T[] {
      const stmt = db.query(query);
      if (stmt.columnNames.length > 0) {
        return stmt.all(...(params as any[])) as T[];
      }
      stmt.run(...(params as any[]));
      return [];
    },
  };
  return { db, sql };
}

function createInMemoryWorkspace(): {
  rawFiles: Map<string, string>;
  ws: ComputerWorkspaceLike;
} {
  const rawFiles = new Map<string, string>();
  const dirs = new Set<string>(["/"]);
  const ws: ComputerWorkspaceLike = {
    fs: {
      async readFile(path: string): Promise<string> {
        const val = rawFiles.get(path);
        if (val === undefined) throw new Error(`ENOENT: ${path}`);
        return val;
      },
      async writeFile(path: string, content: string): Promise<void> {
        rawFiles.set(path, content);
      },
      async ls(prefix = "/"): Promise<string[]> {
        const normalized = prefix.endsWith("/") ? prefix : `${prefix}/`;
        return Array.from(rawFiles.keys()).filter((k) => k.startsWith(normalized) || k === prefix);
      },
      async stat(path: string) {
        if (rawFiles.has(path)) {
          return { size: rawFiles.get(path)!.length, isDirectory: false };
        }
        if (dirs.has(path)) {
          return { size: 0, isDirectory: true };
        }
        throw new Error(`ENOENT: ${path}`);
      },
      async rm(path: string): Promise<void> {
        rawFiles.delete(path);
      },
      async mkdir(path: string): Promise<void> {
        dirs.add(path);
      },
    },
  };
  return { rawFiles, ws };
}

function createInMemoryR2(): { objects: Map<string, string>; r2: R2BucketLike } {
  const objects = new Map<string, string>();
  const r2: R2BucketLike = {
    async get(key: string) {
      const val = objects.get(key);
      if (val === undefined) return null;
      return { text: async () => val };
    },
    async put(key: string, value: string) {
      objects.set(key, value);
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
  return { objects, r2 };
}

describe("WorkspaceAdapter + R2 Spillover", () => {
  test("stores small files in DO SQLite and spills /artifacts/ and >64KB files to R2", async () => {
    const { rawFiles, ws } = createInMemoryWorkspace();
    const { objects, r2 } = createInMemoryR2();
    const adapter = new CloudflareWorkspaceAdapter({ workspace: ws, r2 });

    // Small normal file -> sqlite
    const smallRes = await adapter.writeFile("/notes/tiny.md", "hello world");
    expect(smallRes.storedIn).toBe("sqlite");
    expect(objects.size).toBe(0);
    expect(await adapter.readFile("/notes/tiny.md")).toBe("hello world");

    // /artifacts/ prefix -> R2 pointer
    const artRes = await adapter.writeFile("/artifacts/report.json", '{"ok":true}');
    expect(artRes.storedIn).toBe("r2");
    expect(objects.has(artRes.r2Key!)).toBe(true);
    expect(rawFiles.get("/artifacts/report.json")).toContain("__r2_ref");
    expect(await adapter.readFile("/artifacts/report.json")).toBe('{"ok":true}');
    expect((await adapter.stat("/artifacts/report.json")).isR2Backed).toBe(true);

    // Large file > 64KB -> R2 pointer
    const big = "x".repeat(70 * 1024);
    const bigRes = await adapter.writeFile("/memory/big.txt", big);
    expect(bigRes.storedIn).toBe("r2");
    expect(await adapter.readFile("/memory/big.txt")).toBe(big);

    // Delete removes both pointer and R2 object
    await adapter.deleteFile("/artifacts/report.json");
    expect(objects.has(artRes.r2Key!)).toBe(false);
    expect(rawFiles.has("/artifacts/report.json")).toBe(false);
  });

  test("falls back cleanly to DO SQLite when R2 is unbound", async () => {
    const { ws } = createInMemoryWorkspace();
    const adapter = new CloudflareWorkspaceAdapter({ workspace: ws });
    const res = await adapter.writeFile("/artifacts/local.txt", "no-r2-here");
    expect(res.storedIn).toBe("sqlite");
    expect(await adapter.readFile("/artifacts/local.txt")).toBe("no-r2-here");
  });
});

describe("Dynamic Workers Code Mode", () => {
  test("returns not_configured when LOADER binding is absent", async () => {
    const res = await executeSandboxedCode({ code: "return 2 + 2;" });
    expect(res.ok).toBe(false);
    expect(res.mode).toBe("not_configured");
  });

  test("invokes LOADER with globalOutbound: null by default and returns structured result", async () => {
    let capturedConfig: { globalOutbound?: null; mainModule: string; modules: Record<string, string> } | null = null;
    const loader: DynamicWorkerLoaderLike = {
      load(cfg) {
        capturedConfig = cfg;
        return {
          getEntrypoint() {
            return {
              async fetch() {
                return new Response(JSON.stringify({ ok: true, result: { sum: 42 } }), {
                  headers: { "Content-Type": "application/json" },
                });
              },
            };
          },
        };
      },
    };

    const res = await executeSandboxedCode({
      loader,
      code: "return { sum: input.a + input.b };",
      input: { a: 40, b: 2 },
    });

    expect(res.ok).toBe(true);
    expect(res.mode).toBe("dynamic_worker");
    expect(res.result).toEqual({ sum: 42 });
    expect(capturedConfig).not.toBeNull();
    expect(capturedConfig!.globalOutbound).toBeNull();
  });
});

describe("HITL ApprovalQueue + Telegram Keyboard", () => {
  test("manages pending -> approved -> executed and pending -> rejected transitions", async () => {
    const { sql } = createTestSql();
    const queue = new ApprovalQueue(sql);
    queue.initSchema();

    queue.registerHandler("workspace_write", async (record) => {
      return { wrote: record.payload.path };
    });

    const req1 = queue.requestApproval({
      id: "apr_test_1",
      actionType: "workspace_write",
      title: "Update Constitution",
      summary: "Append new focus invariant",
      payload: { path: "/constitution.md", content: "# v2" },
    });
    expect(req1.status).toBe("pending");
    expect(queue.countPending()).toBe(1);

    const kb = buildApprovalInlineKeyboard(req1.id);
    expect(kb.inline_keyboard[0][0].callback_data).toBe("cp:approve:apr_test_1");
    expect(kb.inline_keyboard[0][0].style).toBe("success");
    expect(kb.inline_keyboard[0][1].callback_data).toBe("cp:reject:apr_test_1");
    expect(kb.inline_keyboard[0][1].style).toBe("danger");

    const html = buildApprovalCardHtml({
      id: req1.id,
      actionType: req1.action_type,
      title: req1.title,
      summary: req1.summary,
    });
    expect(html).toContain("Approval Required");

    const executed = await queue.approveExecution("apr_test_1", "telegram");
    expect(executed.status).toBe("executed");
    expect(executed.result).toEqual({ wrote: "/constitution.md" });
    expect(queue.countPending()).toBe(0);

    const req2 = queue.requestApproval({
      id: "apr_test_2",
      actionType: "code_exec",
      title: "Run cleanup",
      summary: "Delete temp files",
      payload: { code: "return true" },
    });
    const rejected = queue.rejectExecution(req2.id, "not needed", { decidedBy: "telegram" });
    expect(rejected.status).toBe("rejected");
    expect(rejected.error).toBe("not needed");
  });
});

describe("Bi-Temporal PropertyGraph", () => {
  test("migrates legacy edges table idempotently and supports supersedeEdge + asOf traversal", () => {
    const { db, sql } = createTestSql();
    // Simulate legacy pre-Phase-1 edges table without temporal columns
    db.run(`CREATE TABLE edges (
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      relation TEXT NOT NULL,
      weight REAL DEFAULT 1.0,
      created_at TEXT,
      PRIMARY KEY(source_id, target_id, relation)
    )`);
    db.run(
      `INSERT INTO edges (source_id, target_id, relation, weight, created_at)
       VALUES ('a', 'b', 'feeds', 0.9, '2026-12-01T00:00:00.000Z')`
    );

    const graph = new PropertyGraph(sql);
    graph.initSchema();
    // Running initSchema twice must remain idempotent
    graph.initSchema();

    const t1 = new Date("2026-12-01T00:00:00.000Z");
    const t2 = new Date("2026-12-15T00:00:00.000Z");
    graph.upsertNode({ id: "a", title: "A", state: "active", now: t1 });
    graph.upsertNode({ id: "b", title: "B", state: "active", now: t1 });
    graph.upsertNode({ id: "c", title: "C", state: "active", now: t2 });

    // Supersede a->b with a->c
    graph.supersedeEdge("a", "b", "feeds", t2);
    graph.linkNodes("a", "c", "feeds", 1.0, t2);

    // Current traversal only sees active edge a->c
    const current = graph.traverseNeighbors("a", 1, "out");
    expect(current.map((r) => r.node.id)).toEqual(["c"]);

    // Point-in-time query before t2 still sees a->b
    const historical = graph.traverseNeighbors("a", 1, "out", "2026-12-10T00:00:00.000Z");
    expect(historical.map((r) => r.node.id)).toEqual(["b"]);
  });
});

describe("3-Phase Dream Consolidation", () => {
  test("promotes experiment nodes (>=3 sessions), flags stale nodes (>=14d), and writes journal", async () => {
    const { sql } = createTestSql();
    const graph = new PropertyGraph(sql);
    graph.initSchema();
    const { ws } = createInMemoryWorkspace();
    const adapter = new CloudflareWorkspaceAdapter({ workspace: ws });

    const now = new Date("2026-12-27T04:00:00.000Z");
    graph.upsertNode({
      id: "ready-node",
      title: "Ready Node",
      state: "active",
      evolution_status: "experiment",
      sessions_count: 3,
      last_touched_at: "2026-12-26T10:00:00.000Z",
      now,
    });
    graph.upsertNode({
      id: "stale-node",
      title: "Stale Node",
      state: "active",
      evolution_status: "proven",
      sessions_count: 5,
      last_touched_at: "2026-12-01T00:00:00.000Z",
      now,
    });
    graph.recordInteraction("human_signal", "ok", new Date("2026-12-26T12:00:00.000Z"));

    // Dry run does not mutate or write journal
    const dry = await runDreamConsolidation({
      graph,
      workspace: adapter,
      options: { now, dryRun: true },
    });
    expect(dry.promotedNodes.map((n) => n.id)).toEqual(["ready-node"]);
    expect(dry.staleCandidates.map((n) => n.id)).toEqual(["stale-node"]);
    expect(dry.journalWritten).toBe(false);
    expect(graph.getNode("ready-node")?.evolution_status).toBe("experiment");

    // Live run promotes and persists journal
    const live = await runDreamConsolidation({
      graph,
      workspace: adapter,
      options: { now, dryRun: false },
    });
    expect(live.journalWritten).toBe(true);
    expect(graph.getNode("ready-node")?.evolution_status).toBe("proven");
    expect(await adapter.readFile(DREAM_JOURNAL_PATH)).toContain("Ready Node");
  });
});

describe("Hermes SkillStore + 7-Day Curator", () => {
  test("seeds starter skills, tracks uses, promotes (>=3 uses), archives stale experiments, and writes log", async () => {
    const { ws } = createInMemoryWorkspace();
    const adapter = new CloudflareWorkspaceAdapter({ workspace: ws });
    const store = new SkillStore(adapter);

    const oldDate = new Date("2026-12-01T00:00:00.000Z");
    const now = new Date("2026-12-27T04:00:00.000Z");

    await store.ensureSeeded(oldDate);
    const seeded = await store.listSkills();
    expect(seeded.map((s) => s.slug)).toEqual(["iitm-pyq-drill", "transition-bridge"]);

    // Use iitm-pyq-drill 3 times -> should be promoted
    await store.recordSkillUse("iitm-pyq-drill", now);
    await store.recordSkillUse("iitm-pyq-drill", now);
    await store.recordSkillUse("iitm-pyq-drill", now);

    // transition-bridge has 0 uses and is >14d old -> should be archived
    const report = await store.runCurator({ now, dryRun: false });
    expect(report.promoted).toEqual([{ slug: "iitm-pyq-drill", uses: 3 }]);
    expect(report.archived.map((a) => a.slug)).toEqual(["transition-bridge"]);
    expect(report.logWritten).toBe(true);

    expect((await store.getSkill("iitm-pyq-drill"))?.status).toBe("proven");
    expect((await store.getSkill("transition-bridge"))?.status).toBe("archived");
    expect(await adapter.readFile(CURATOR_LOG_PATH)).toContain("iitm-pyq-drill");
  });
});

describe("Gemini Planning Harness fallback", () => {
  test("returns deterministic fallback when GEMINI_API_KEY is absent", async () => {
    const { sql } = createTestSql();
    const graph = new PropertyGraph(sql);
    graph.initSchema();
    const queue = new ApprovalQueue(sql);
    queue.initSchema();
    const { ws } = createInMemoryWorkspace();
    const adapter = new CloudflareWorkspaceAdapter({ workspace: ws });

    const plan = await planWithApprovalHarness({
      goal: "Organize IITM revision",
      graph,
      workspace: adapter,
      approvals: queue,
    });
    expect(plan.source).toBe("fallback");
    expect(plan.proposedActions).toEqual([]);
  });
});
