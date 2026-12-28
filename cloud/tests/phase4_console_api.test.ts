import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { PropertyGraph, type SqlExecutor, type SqlValue } from "../src/graph.js";
import { isAllowedWorkspacePath } from "../src/workspace.js";

function createTestSql(): SqlExecutor {
  const db = new Database(":memory:");
  return {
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
}

describe("Phase 4 — Cloud Brain Console API Helpers", () => {
  test("isAllowedWorkspacePath strictly path-jails reads and writes", () => {
    expect(isAllowedWorkspacePath("/constitution.md", "read")).toBe(true);
    expect(isAllowedWorkspacePath("/constitution.md", "write")).toBe(true);
    expect(isAllowedWorkspacePath("/sops/ooda.md", "write")).toBe(true);
    expect(isAllowedWorkspacePath("/memory/dream-latest.md", "write")).toBe(true);
    expect(isAllowedWorkspacePath("/skills/morning.md", "write")).toBe(true);

    // Quests readable, not directly writable via editor
    expect(isAllowedWorkspacePath("/quests/iitm.md", "read")).toBe(true);
    expect(isAllowedWorkspacePath("/quests/iitm.md", "write")).toBe(false);

    // Traversal & outside paths rejected
    expect(isAllowedWorkspacePath("/../etc/passwd", "read")).toBe(false);
    expect(isAllowedWorkspacePath("/memory/../secret", "write")).toBe(false);
    expect(isAllowedWorkspacePath("/.env", "read")).toBe(false);
    expect(isAllowedWorkspacePath("constitution.md", "write")).toBe(false);
  });

  test("listRecentInteractions and exploreGraph return logs + bi-temporal edges", () => {
    const sql = createTestSql();
    const graph = new PropertyGraph(sql);
    graph.initSchema();

    graph.upsertNode({ id: "a", title: "Node A", tags: ["focus"] });
    graph.upsertNode({ id: "b", title: "Node B", tags: ["focus"] });
    graph.upsertNode({ id: "c", title: "Node C", tags: ["focus"] });

    graph.linkNodes("a", "b", "drives");
    graph.linkNodes("a", "c", "drives", 1.0, new Date(), { supersedeExisting: true });

    graph.recordInteraction("ooda_noop", "quiet hours");
    graph.recordInteraction("human_signal", "tg_text");

    const logs = graph.listRecentInteractions(10);
    expect(logs.length).toBe(2);
    expect(logs[0].kind).toBe("human_signal");

    const all = graph.exploreGraph({ includeSuperseded: true, limit: 10 });
    expect(all.nodes.length).toBe(3);
    expect(all.edges.length).toBe(2);
    expect(all.edges.some((e) => Boolean(e.superseded_at))).toBe(true);

    const activeOnly = graph.exploreGraph({ includeSuperseded: false, limit: 10 });
    expect(activeOnly.edges.length).toBe(1);
    expect(activeOnly.edges[0].target_id).toBe("c");
  });
});
