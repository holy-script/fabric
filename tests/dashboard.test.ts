import { describe, test, expect, beforeAll } from "bun:test";
import handler from "../api/dashboard.js";

describe("Visual HUD & Mission Control Dashboard QC Suite", () => {
  let html = "";
  let statusCode = 0;

  beforeAll(async () => {
    const req = {
      method: "GET",
      url: "/api/dashboard",
      headers: { host: "localhost:3000" },
    };

    const res = {
      statusCode: 200,
      setHeader: () => {},
      end: (data: string) => {
        html = data;
        statusCode = res.statusCode;
      },
    };

    await handler(req as any, res as any);
  });

  test("generates Mission Control SPA with all 5 Bento panels", () => {
    expect(statusCode).toBe(200);
    expect(html.length).toBeGreaterThan(8000);

    expect(html.includes('id="panelCortex"')).toBe(true);
    expect(html.includes('id="panelQuests"')).toBe(true);
    expect(html.includes('id="panelApprovals"')).toBe(true);
    expect(html.includes('id="panelGraphSkills"')).toBe(true);
    expect(html.includes('id="panelGateway"')).toBe(true);
    expect(html.includes('id="quotaGrid"')).toBe(true);
    expect(html.includes('id="questList"')).toBe(true);
    expect(html.includes('id="artifactModal"')).toBe(true);
    expect(html.includes('id="authModal"')).toBe(true);
  });

  test("all inline script tags parse with zero JavaScript syntax errors", () => {
    const scriptMatches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    expect(scriptMatches.length).toBeGreaterThan(0);

    for (const match of scriptMatches) {
      const code = match[1].trim();
      if (!code) continue;

      expect(() => {
        new Function(code);
      }).not.toThrow();
    }
  });

  test("getGraphSummary returns bundled fallback data with full graph connectivity", async () => {
    const { getGraphSummary } = await import("../src/graph/query.js");
    const summary = await getGraphSummary(false);
    expect(summary.nodes.length).toBeGreaterThanOrEqual(90);
    expect(summary.edges.length).toBeGreaterThanOrEqual(150);
    expect(summary.clusters.length).toBeGreaterThanOrEqual(10);
  });
});
