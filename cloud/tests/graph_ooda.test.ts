import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { PropertyGraph, type SqlExecutor, type SqlValue } from "../src/graph.js";
import { evaluateOodaTick, isWithinQuietHours, runOptionalCronWatchdog } from "../src/ooda.js";
import { buildSeedPayload } from "../scripts/seed.js";

function createTestGraph(): { db: Database; graph: PropertyGraph } {
  const db = new Database(":memory:");
  const executor: SqlExecutor = {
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
  const graph = new PropertyGraph(executor);
  graph.initSchema();
  return { db, graph };
}

describe("PropertyGraph (SQLite)", () => {
  test("creates schema, upserts nodes with overlapping tags, and queries dynamic lenses", () => {
    const { db, graph } = createTestGraph();

    const tables = db
      .query(
        `SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name`
      )
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);
    expect(tableNames).toContain("nodes");
    expect(tableNames).toContain("node_tags");
    expect(tableNames).toContain("edges");
    expect(tableNames).toContain("sensor_readings");
    expect(tableNames).toContain("interaction_log");

    const t0 = new Date("2026-12-20T04:00:00Z");
    graph.upsertNode({
      id: "n-cn",
      title: "TCP Congestion Control",
      state: "active",
      level: 2,
      evolution_status: "proven",
      what_works: "Packet-trace diagrams + BBR comparison",
      failure_mode: "Reading RFC prose passively without drawing state machine",
      next_atom: "Sketch AIMD sawtooth for 5 mins",
      refs: ["iitm-cn-w3"],
      tags: ["IITM", "Systems", "DeepWork"],
      now: t0,
    });

    graph.upsertNode({
      id: "n-foci",
      title: "FOCI Diaphragmatic Breath Calibration",
      state: "incubating",
      level: 1,
      evolution_status: "experiment",
      what_works: "20-minute afternoon reset before coding",
      next_atom: "Run 3m box breathing baseline",
      tags: ["Bio", "DeepWork", "Calm"],
      now: new Date(t0.getTime() + 1000),
    });

    graph.upsertNode({
      id: "n-old-music",
      title: "Sonic Mind Late-Night Ambient Mix",
      state: "archived",
      tags: ["Bio", "Music"],
      now: new Date(t0.getTime() + 2000),
    });

    // Union lens on ["deepwork", "bio"] ranks node matching both tags first, then by updated_at DESC
    const unionResults = graph.queryByLens(["DeepWork", "Bio"]);
    expect(unionResults.map((n) => n.id)).toEqual([
      "n-foci",
      "n-old-music",
      "n-cn",
    ]);
    expect(unionResults[0].tags).toEqual(["bio", "calm", "deepwork"]);

    // State-filtered union lens excludes archived nodes
    const activeUnion = graph.queryByLens(["DeepWork", "Bio"], ["active", "incubating"]);
    expect(activeUnion.map((n) => n.id)).toEqual(["n-foci", "n-cn"]);

    // Intersection lens (matchAll) with state filter
    const strictResults = graph.queryByLens(["DeepWork", "Bio"], ["incubating"], {
      matchAll: true,
    });
    expect(strictResults.map((n) => n.id)).toEqual(["n-foci"]);

    // FTS5 search
    const searchHits = graph.searchNodes("sawtooth");
    expect(searchHits.map((n) => n.id)).toEqual(["n-cn"]);
  });

  test("WITH RECURSIVE multi-hop traversal handles depth and cycles", () => {
    const { graph } = createTestGraph();
    const now = new Date("2026-12-20T05:00:00Z");

    graph.upsertNode({ id: "A", title: "Root Node", state: "active", now });
    graph.upsertNode({ id: "B", title: "Hop 1 Branch", state: "active", now });
    graph.upsertNode({ id: "C", title: "Hop 2 Leaf", state: "incubating", now });
    graph.upsertNode({ id: "D", title: "Hop 3 Deep", state: "active", now });

    graph.linkNodes("A", "B", "unblocks", 0.9, now);
    graph.linkNodes("B", "C", "feeds", 0.8, now);
    graph.linkNodes("C", "D", "inspires", 0.7, now);
    // Cycle back to A should not loop infinitely or revisit A
    graph.linkNodes("C", "A", "references", 0.5, now);

    const depth2 = graph.traverseNeighbors("A", 2, "out");
    expect(depth2.map((r) => `${r.node.id}:${r.depth}`)).toEqual([
      "B:1",
      "C:2",
    ]);

    const depth3 = graph.traverseNeighbors("A", 3, "out");
    expect(depth3.map((r) => `${r.node.id}:${r.depth}`)).toEqual([
      "B:1",
      "C:2",
      "D:3",
    ]);
  });

  test("detects starved active/incubating nodes ordered by oldest last_touched_at", () => {
    const { graph } = createTestGraph();

    graph.upsertNode({
      id: "starved-oldest",
      title: "Oldest Untouched Incubator",
      state: "incubating",
      last_touched_at: "2026-12-10T08:00:00Z",
    });
    graph.upsertNode({
      id: "starved-mid",
      title: "Mid Active Node",
      state: "active",
      last_touched_at: "2026-12-15T08:00:00Z",
    });
    graph.upsertNode({
      id: "fresh-node",
      title: "Recently Touched",
      state: "active",
      last_touched_at: "2026-12-19T22:00:00Z",
    });
    graph.upsertNode({
      id: "archived-very-old",
      title: "Archived Should Be Excluded",
      state: "archived",
      last_touched_at: "2026-11-01T00:00:00Z",
    });

    const starved = graph.findStarvedNodes(2);
    expect(starved.map((n) => n.id)).toEqual(["starved-oldest", "starved-mid"]);
  });

  test("gates sensor freshness and separates human signals from system nudges", () => {
    const { graph } = createTestGraph();
    const now = new Date("2026-12-20T10:00:00Z");

    graph.recordSensor(
      {
        source: "foci_ble",
        available: true,
        updated_at: "2026-12-20T09:45:00Z", // 15m old, stale_after 30m -> fresh
        stale_after_minutes: 30,
        payload: { breathRate: 13.5, transitionReady: true },
      },
      now
    );
    graph.recordSensor(
      {
        source: "calendar_ics",
        available: true,
        updated_at: "2026-12-20T07:00:00Z", // 180m old, stale_after 60m -> stale
        stale_after_minutes: 60,
        payload: { freeWindowMin: 45 },
      },
      now
    );
    graph.recordSensor(
      {
        source: "android_adb",
        available: false,
        updated_at: "2026-12-20T09:59:00Z",
        stale_after_minutes: 15,
      },
      now
    );

    const fresh = graph.getFreshSensors(now);
    expect(fresh.map((s) => s.source)).toEqual(["foci_ble"]);

    // Human signal 8h ago; system OODA nudge 1h ago should NOT reset human silence
    graph.recordInteraction(
      "human_signal",
      "replied ok",
      new Date("2026-12-20T02:00:00Z")
    );
    graph.recordInteraction(
      "ooda_state_probe",
      "sent probe",
      new Date("2026-12-20T09:00:00Z")
    );

    const hours = graph.getHoursSinceLastHumanSignal(now);
    expect(hours).toBeCloseTo(8, 5);

    // Recording kind: "busy" resets silence timer so stale silence doesn't fire after busy window expires
    graph.recordInteraction(
      "busy",
      "busy_120m",
      new Date("2026-12-20T09:30:00Z")
    );
    const hoursAfterBusy = graph.getHoursSinceLastHumanSignal(now);
    expect(hoursAfterBusy).toBeCloseTo(0.5, 5);
  });

  test("touchNodeIfExists advances starvation queue and ignores missing nodes", () => {
    const { graph } = createTestGraph();
    graph.upsertNode({
      id: "node-a",
      title: "First Starved",
      state: "active",
      sessions_count: 1,
      last_touched_at: "2026-12-10T08:00:00Z",
    });
    graph.upsertNode({
      id: "node-b",
      title: "Second Starved",
      state: "active",
      sessions_count: 0,
      last_touched_at: "2026-12-12T08:00:00Z",
    });

    expect(graph.findStarvedNodes(2).map((n) => n.id)).toEqual(["node-a", "node-b"]);

    // Missing node returns null and never creates a phantom node
    const missing = graph.touchNodeIfExists("does-not-exist", {
      incrementSessions: true,
      now: new Date("2026-12-20T10:00:00Z"),
    });
    expect(missing).toBeNull();
    expect(graph.getNode("does-not-exist")).toBeNull();

    // Touching node-a updates last_touched_at, increments sessions_count, and moves node-b to front
    const touched = graph.touchNodeIfExists("node-a", {
      incrementSessions: true,
      now: new Date("2026-12-20T10:00:00Z"),
    });
    expect(touched).not.toBeNull();
    expect(touched!.sessions_count).toBe(2);
    expect(touched!.last_touched_at).toBe("2026-12-20T10:00:00.000Z");
    expect(graph.findStarvedNodes(2).map((n) => n.id)).toEqual(["node-b", "node-a"]);
  });
});

describe("OODA & Silence-Decay Engine", () => {
  test("enforces IST quiet hours (23:00-08:00 Asia/Kolkata)", () => {
    // 23:30 IST = 18:00 UTC
    const lateNightIst = new Date("2026-12-20T18:00:00Z");
    expect(isWithinQuietHours(lateNightIst, "23:00-08:00", "Asia/Kolkata")).toEqual({
      inQuietHours: true,
      localTimeHHMM: "23:30",
    });

    // 07:45 IST = 02:15 UTC
    const earlyMorningIst = new Date("2026-12-20T02:15:00Z");
    expect(isWithinQuietHours(earlyMorningIst, "23:00-08:00", "Asia/Kolkata")).toEqual({
      inQuietHours: true,
      localTimeHHMM: "07:45",
    });

    // 10:30 IST = 05:00 UTC
    const daytimeIst = new Date("2026-12-20T05:00:00Z");
    expect(isWithinQuietHours(daytimeIst, "23:00-08:00", "Asia/Kolkata")).toEqual({
      inQuietHours: false,
      localTimeHHMM: "10:30",
    });

    const quietDecision = evaluateOodaTick({
      now: lateNightIst,
      hoursSinceHumanSignal: 12,
      freshSensors: [],
      starvedNodes: [],
    });
    expect(quietDecision.shouldAct).toBe(false);
    expect(quietDecision.action).toBe("noop");
    expect(quietDecision.diagnostics.inQuietHours).toBe(true);
  });

  test("enforces busyUntil and 90-minute interjection budget cooldown", () => {
    const activeDayIst = new Date("2026-12-20T05:00:00Z"); // 10:30 IST

    const busyDecision = evaluateOodaTick({
      now: activeDayIst,
      busyUntil: "2026-12-20T06:00:00Z",
      hoursSinceHumanSignal: 8,
      freshSensors: [],
      starvedNodes: [],
    });
    expect(busyDecision.shouldAct).toBe(false);
    expect(busyDecision.diagnostics.isBusy).toBe(true);

    const cooldownDecision = evaluateOodaTick({
      now: activeDayIst,
      lastNudgeAt: "2026-12-20T04:00:00Z", // 60m ago < 90m
      hoursSinceHumanSignal: 8,
      freshSensors: [],
      starvedNodes: [],
    });
    expect(cooldownDecision.shouldAct).toBe(false);
    expect(cooldownDecision.diagnostics.inCooldown).toBe(true);
  });

  test("recommends 3s State Probe at >= 6h silence and zero-guilt starved wildcard at >= 24h", () => {
    const activeDayIst = new Date("2026-12-20T05:00:00Z"); // 10:30 IST

    const probeDecision = evaluateOodaTick({
      now: activeDayIst,
      lastNudgeAt: "2026-12-20T02:00:00Z", // 180m ago >= 90m
      hoursSinceHumanSignal: 7.5,
      freshSensors: [],
      starvedNodes: [],
    });
    expect(probeDecision.shouldAct).toBe(true);
    expect(probeDecision.action).toBe("state_probe");

    // Deep silence >= 24h cuts frequency (extended 360m cooldown)
    const suppressedDeepSilence = evaluateOodaTick({
      now: activeDayIst,
      lastNudgeAt: "2026-12-20T02:00:00Z", // 180m ago < 360m extended cooldown
      hoursSinceHumanSignal: 28,
      freshSensors: [],
      starvedNodes: [
        {
          id: "n-starved",
          title: "Bayesian Networks Intuition",
          state: "incubating",
          level: 1,
          evolution_status: "experiment",
          what_works: null,
          failure_mode: null,
          next_atom: "Read 1 worked example",
          refs: [],
          sessions_count: 0,
          last_touched_at: "2026-12-18T00:00:00Z",
          created_at: "2026-12-18T00:00:00Z",
          updated_at: "2026-12-18T00:00:00Z",
          tags: ["iitm"],
        },
      ],
    });
    expect(suppressedDeepSilence.shouldAct).toBe(false);
    expect(suppressedDeepSilence.diagnostics.inCooldown).toBe(true);

    // Once extended cooldown passes, surfaces 1 nourishing starved node with zero guilt
    const nourishDecision = evaluateOodaTick({
      now: activeDayIst,
      lastNudgeAt: "2026-12-19T22:00:00Z", // 420m ago >= 360m
      hoursSinceHumanSignal: 28,
      freshSensors: [],
      starvedNodes: [
        {
          id: "n-starved",
          title: "Bayesian Networks Intuition",
          state: "incubating",
          level: 1,
          evolution_status: "experiment",
          what_works: null,
          failure_mode: null,
          next_atom: "Read 1 worked example",
          refs: [],
          sessions_count: 0,
          last_touched_at: "2026-12-18T00:00:00Z",
          created_at: "2026-12-18T00:00:00Z",
          updated_at: "2026-12-18T00:00:00Z",
          tags: ["iitm"],
        },
      ],
    });
    expect(nourishDecision.shouldAct).toBe(true);
    expect(nourishDecision.action).toBe("nourish_wildcard");
    expect(nourishDecision.targetNode?.id).toBe("n-starved");
    expect(nourishDecision.message).toContain("no pressure");
  });

  test("guards transition_nudge against recent human activity (< 1.5h)", () => {
    const activeDayIst = new Date("2026-12-20T05:00:00Z"); // 10:30 IST
    const readySensor = {
      source: "calendar",
      available: true,
      updated_at: "2026-12-20T04:55:00Z",
      stale_after_minutes: 30,
      payload: { transitionReady: true },
      is_fresh: true,
    };
    const starvedNode = {
      id: "n-starved",
      title: "TCP Congestion Control",
      state: "active",
      level: 1,
      evolution_status: "experiment",
      what_works: null,
      failure_mode: null,
      next_atom: "Draw AIMD sawtooth",
      refs: [],
      sessions_count: 0,
      last_touched_at: "2026-12-18T00:00:00Z",
      created_at: "2026-12-18T00:00:00Z",
      updated_at: "2026-12-18T00:00:00Z",
      tags: ["iitm"],
    };

    // Recent human signal (0.5h ago < 1.5h): suppress transition_nudge
    const suppressed = evaluateOodaTick({
      now: activeDayIst,
      hoursSinceHumanSignal: 0.5,
      freshSensors: [readySensor],
      starvedNodes: [starvedNode],
    });
    expect(suppressed.shouldAct).toBe(false);
    expect(suppressed.action).toBe("noop");

    // Idle >= 1.5h (2.0h ago): fires transition_nudge
    const fired = evaluateOodaTick({
      now: activeDayIst,
      hoursSinceHumanSignal: 2.0,
      freshSensors: [readySensor],
      starvedNodes: [starvedNode],
    });
    expect(fired.shouldAct).toBe(true);
    expect(fired.action).toBe("transition_nudge");
    expect(fired.targetNode?.id).toBe("n-starved");
  });

  test("optional self-healing cron watchdog respects ENABLE_CRON_WATCHDOG and dryRun", async () => {
    let disabledFetched = false;
    const disabled = await runOptionalCronWatchdog({
      vercelUrl: "https://fabric-one-sage.vercel.app",
      enabled: false,
      dryRun: true,
      fetcher: (async () => {
        disabledFetched = true;
        return new Response("unexpected", { status: 500 });
      }) as typeof fetch,
    });
    expect(disabled).toEqual({ called: false, ok: true });
    expect(disabledFetched).toBe(false);

    const liveCalls: Array<{ url: string; auth?: string; method?: string }> = [];
    const liveRes = await runOptionalCronWatchdog({
      vercelUrl: "https://fabric-one-sage.vercel.app",
      apiSecret: "sec-123",
      enabled: true,
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        liveCalls.push({
          url: String(url),
          auth: headers["Authorization"],
          method: init?.method,
        });
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(liveRes).toEqual({ called: true, ok: true, status: 200 });
    expect(liveCalls).toEqual([
      {
        url: "https://fabric-one-sage.vercel.app/api/cron?job=dispatch",
        auth: "Bearer sec-123",
        method: "GET",
      },
    ]);

    const calls: string[] = [];
    const dryRes = await runOptionalCronWatchdog({
      vercelUrl: "https://fabric-one-sage.vercel.app/",
      apiSecret: "sec-123",
      enabled: true,
      dryRun: true,
      fetcher: (async (url: RequestInfo | URL) => {
        calls.push(String(url));
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(dryRes).toEqual({ called: true, ok: true, status: 200 });
    expect(calls[0]).toBe(
      "https://fabric-one-sage.vercel.app/api/cron?job=dispatch&dryRun=true"
    );

    const errRes = await runOptionalCronWatchdog({
      vercelUrl: "https://fabric-one-sage.vercel.app",
      apiSecret: "sec-123",
      enabled: true,
      fetcher: (async () => {
        throw new Error("network down");
      }) as typeof fetch,
    });
    expect(errRes).toEqual({
      called: true,
      ok: false,
      error: "network down",
    });

    const timeoutRes = await runOptionalCronWatchdog({
      vercelUrl: "https://fabric-one-sage.vercel.app",
      apiSecret: "sec-123",
      enabled: true,
      timeoutMs: 10,
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        });
      }) as typeof fetch,
    });
    expect(timeoutRes.called).toBe(true);
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error).toBeDefined();
  });
});

describe("Seed payload", () => {
  test("buildSeedPayload reflects Dec 27, 2026 active threads and fabric-pipe node", () => {
    const payload = buildSeedPayload();
    const byId = new Map(payload.nodes.map((n) => [n.id, n]));

    // All nodes are idempotent (never fabricate a human signal per node)
    expect(payload.nodes.every((n) => n.recordHumanSignal === false)).toBe(true);

    // IITM Jan 10, 2027 End-Term Exam Sprint
    for (const id of ["iitm-cn", "iitm-csd", "iitm-bdbn"]) {
      const node = byId.get(id);
      expect(node).toBeDefined();
      expect(node?.next_atom).toContain("Jan 10, 2027 End-Term Exam Sprint");
      expect(node?.what_works).toContain("Phase 2 deep walkthrough");
    }

    // Updated Nandan Kanan Homestay Website (v1)
    const homestay = byId.get("nandan-kanan-homestay");
    expect(homestay?.title).toBe("Nandan Kanan Homestay Website (v1)");
    expect(homestay?.next_atom).toContain("Niraj Dangwal");
    expect(homestay?.tags).toEqual(["business", "web", "ship"]);

    // Home Fitness includes morning mobility + vocal resonance/posture stack
    const fitness = byId.get("home-fitness");
    expect(fitness?.what_works.toLowerCase()).toContain("morning mobility");
    expect(fitness?.what_works.toLowerCase()).toContain("vocal resonance/posture");

    // New FabricPipe & Sonic Mind node + edge to fabric-os
    const pipe = byId.get("fabric-pipe");
    expect(pipe).toBeDefined();
    expect(pipe?.title).toBe("FabricPipe & Sonic Mind");
    expect(pipe?.state).toBe("incubating");
    expect(pipe?.level).toBe(1);
    expect(pipe?.evolution_status).toBe("experiment");
    expect(pipe?.tags).toEqual(["music", "android", "systems"]);
    expect(pipe?.next_atom).toBe("Audit NewPipe sync contract & Android CI workflow");

    expect(
      payload.edges.some(
        (e) =>
          e.source_id === "fabric-pipe" &&
          e.target_id === "fabric-os" &&
          e.relation === "extends" &&
          e.weight === 0.85
      )
    ).toBe(true);
  });
});
