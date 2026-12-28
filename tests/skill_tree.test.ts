import { describe, expect, test } from "bun:test";
import {
  SKILL_TREE_BRANCHES,
  SKILL_TREE_SEED_NODES,
  SKILL_TREE_SEED_EDGES,
} from "../src/graph/seed-constellation.js";
import { SEED_NODES, SEED_EDGES } from "../cloud/scripts/seed.js";
import { renderMissionControlHtml } from "../src/web/cockpit-ui.js";
import { CONSOLE_CLIENT_JS } from "../src/web/ui-script.js";
import { getCockpitViewData, executeCockpitAction } from "../src/web/cockpit-api.js";

describe("3D Exploratory Skill Tree & GSAP ScrollTrigger Parallax", () => {
  test("src/graph/seed-constellation.ts and cloud/scripts/seed.ts have exact 25-node & edge parity", () => {
    expect(SKILL_TREE_SEED_NODES.length).toBe(25);
    expect(SEED_NODES.length).toBe(25);
    expect(SKILL_TREE_BRANCHES.length).toBe(4);

    const rootIds = SKILL_TREE_SEED_NODES.map((n) => n.id).sort();
    const cloudIds = SEED_NODES.map((n) => n.id).sort();
    expect(cloudIds).toEqual(rootIds);

    for (const required of [
      "fabric-os",
      "lock-picking",
      "electric-guitar",
      "jlpt-n3",
      "studio-kitchen",
      "skincare-routine",
      "haircare-routine",
      "indie-game-dev",
      "oral-care-dental",
      "kickboxing-drills",
      "dance-movement",
      "vocal-resonance",
      "motorcycling-maintenance",
      "stargazing-astronomy",
    ]) {
      expect(rootIds).toContain(required);
    }

    expect(SKILL_TREE_SEED_EDGES.length).toBeGreaterThanOrEqual(28);
    expect(SEED_EDGES.length).toBe(SKILL_TREE_SEED_EDGES.length);

    const idSet = new Set(rootIds);
    for (const e of SKILL_TREE_SEED_EDGES) {
      expect(idSet.has(e.source_id)).toBe(true);
      expect(idSet.has(e.target_id)).toBe(true);
    }
  });

  test("UI includes GSAP ScrollTrigger CDN tags, 3D Skill Tree canvas, botanical layers, and zero pointermove image shift", () => {
    const html = renderMissionControlHtml();
    expect(html).toContain("gsap@3.12.5/dist/gsap.min.js");
    expect(html).toContain("gsap@3.12.5/dist/ScrollTrigger.min.js");
    expect(html).toContain('id="skillTreeCanvas"');
    expect(html).toContain('id="skillTreeInspector"');
    expect(html).toContain('id="btnSeedGraphNodes"');
    expect(html).toContain("parallax-leaf-left");
    expect(html).toContain("parallax-grass");
    expect(html).toContain("scroll-foliage");

    // Verify client JS parses and does NOT bind pointermove image shifts (--px / --py)
    expect(() => new Function(CONSOLE_CLIENT_JS)).not.toThrow();
    expect(CONSOLE_CLIENT_JS).not.toContain("setProperty('--px'");
    expect(CONSOLE_CLIENT_JS).not.toContain("setProperty('--py'");
    expect(CONSOLE_CLIENT_JS).toContain("ScrollTrigger");
  });

  test("getCockpitViewData('knowledge') returns 25 seeded nodes fallback when Cloud Brain is offline", async () => {
    const res = await getCockpitViewData(
      "knowledge",
      { source: "notion" },
      { cloudBaseUrl: "", skipFirestore: true, timeoutMs: 1500 }
    );
    expect(res.status).toBe(200);
    const bt = (res.body.biTemporalGraph as any) || {};
    expect(bt.seededFallback).toBe(true);
    expect(Array.isArray(bt.nodes)).toBe(true);
    expect(bt.nodes.length).toBe(25);
    expect(Array.isArray(bt.edges)).toBe(true);
    expect(bt.edges.length).toBe(SKILL_TREE_SEED_EDGES.length);
    expect(bt.branches.length).toBe(4);
  });

  test("graph_seed_defaults and graph_node_touch work cleanly against mocked Cloud Brain", async () => {
    const calls: string[] = [];
    const mockFetch = async (url: string | URL | Request, _init?: RequestInit) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const seedRes = await executeCockpitAction(
      "graph_seed_defaults",
      {},
      { cloudBaseUrl: "https://cloud.test", apiSecret: "sec", fetcher: mockFetch as typeof fetch }
    );
    expect(seedRes.status).toBe(200);
    expect(seedRes.body.ok).toBe(true);
    expect(seedRes.body.nodesUpserted).toBe(25);
    expect(seedRes.body.edgesLinked).toBe(SKILL_TREE_SEED_EDGES.length);

    const touchRes = await executeCockpitAction(
      "graph_node_touch",
      { id: "electric-guitar" },
      { cloudBaseUrl: "https://cloud.test", apiSecret: "sec", fetcher: mockFetch as typeof fetch }
    );
    expect(touchRes.status).toBe(200);
    expect(touchRes.body.ok).toBe(true);
    expect(touchRes.body.id).toBe("electric-guitar");
  });
});
