import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  getWritableGraphCachePath,
  persistKnowledgeGraph,
  constructKnowledgeGraph,
  writeGraphCacheSafely,
} from "../src/graph/builder.js";
import {
  getOrLoadGraph,
  saveCurrentGraph,
  searchGraph,
  resetMemoryGraphCache,
} from "../src/graph/query.js";
import { executeFabricTool } from "../src/mcp/tools.js";
import { knowledgeCollection, graphsCollection } from "../src/db/firestore.js";

describe("Graph EROFS & Serverless Cache Resilience", () => {
  const prevVercel = process.env.VERCEL;
  const prevAws = process.env.AWS_LAMBDA_FUNCTION_NAME;
  const tmpCachePath = path.join(os.tmpdir(), "fabric_knowledge_graph.json");

  beforeEach(() => {
    resetMemoryGraphCache();
  });

  afterEach(() => {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;

    if (prevAws === undefined) delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    else process.env.AWS_LAMBDA_FUNCTION_NAME = prevAws;

    resetMemoryGraphCache();
    if (fs.existsSync(tmpCachePath)) {
      try {
        fs.unlinkSync(tmpCachePath);
      } catch {
        // ignore cleanup error
      }
    }
  });

  it("1. getWritableGraphCachePath resolves inside os.tmpdir() under VERCEL or AWS_LAMBDA", () => {
    delete process.env.VERCEL;
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    expect(getWritableGraphCachePath()).toBe(path.resolve(process.cwd(), "data/knowledge_graph.json"));

    process.env.VERCEL = "1";
    const vercelPath = getWritableGraphCachePath();
    expect(vercelPath.startsWith(os.tmpdir())).toBe(true);
    expect(path.basename(vercelPath)).toBe("fabric_knowledge_graph.json");

    delete process.env.VERCEL;
    process.env.AWS_LAMBDA_FUNCTION_NAME = "fabric-mcp-lambda";
    const awsPath = getWritableGraphCachePath();
    expect(awsPath.startsWith(os.tmpdir())).toBe(true);
  });

  it("2. persistKnowledgeGraph and saveCurrentGraph fall back to os.tmpdir() on EROFS without throwing", async () => {
    const graph = constructKnowledgeGraph([]);
    const erofsErr = Object.assign(new Error("EROFS: read-only file system, open '/var/task/data/knowledge_graph.json'"), {
      code: "EROFS",
    });

    const origWrite = fs.writeFileSync.bind(fs);
    const writeSpy = spyOn(fs, "writeFileSync").mockImplementation((filePath: any, data: any, options?: any) => {
      if (String(filePath).includes("/var/task")) {
        throw erofsErr;
      }
      return origWrite(filePath, data, options);
    });
    const origMkdir = fs.mkdirSync.bind(fs);
    const mkdirSpy = spyOn(fs, "mkdirSync").mockImplementation((dirPath: any, options?: any) => {
      if (String(dirPath).includes("/var/task")) {
        throw erofsErr;
      }
      return origMkdir(dirPath, options);
    });
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    const docSpy = spyOn(graphsCollection, "doc").mockReturnValue({
      set: async () => ({}),
    } as any);

    try {
      await persistKnowledgeGraph(graph, {
        persistToFirestore: false,
        cachePath: "/var/task/data/knowledge_graph.json",
      });
      expect(fs.existsSync(tmpCachePath)).toBe(true);

      if (fs.existsSync(tmpCachePath)) fs.unlinkSync(tmpCachePath);

      await saveCurrentGraph(graph, "/var/task/data/knowledge_graph.json");
      expect(fs.existsSync(tmpCachePath)).toBe(true);
    } finally {
      writeSpy.mockRestore();
      mkdirSpy.mockRestore();
      warnSpy.mockRestore();
      docSpy.mockRestore();
    }
  });

  it("3. writeGraphCacheSafely / persistKnowledgeGraph never throw even when ALL disk paths fail with EROFS", async () => {
    const graph = constructKnowledgeGraph([]);
    const erofsErr = Object.assign(new Error("EROFS: read-only file system"), { code: "EROFS" });
    const writeSpy = spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw erofsErr;
    });
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});

    try {
      const written = writeGraphCacheSafely(graph, "/var/task/data/knowledge_graph.json");
      expect(written).toBeNull();
      await expect(
        persistKnowledgeGraph(graph, {
          persistToFirestore: false,
          cachePath: "/var/task/data/knowledge_graph.json",
        })
      ).resolves.toBeUndefined();
    } finally {
      writeSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("4. searchGraph and fabric_search_knowledge succeed cleanly under VERCEL=1 with EROFS cwd", async () => {
    process.env.VERCEL = "1";
    const erofsErr = Object.assign(new Error("EROFS: read-only file system"), { code: "EROFS" });

    const origExists = fs.existsSync.bind(fs);
    const existsSpy = spyOn(fs, "existsSync").mockImplementation((p: any) => {
      const s = String(p);
      if (
        s.endsWith("data/knowledge_graph.json") ||
        s.endsWith(".reels_import_checkpoint.json") ||
        s.endsWith("saved_posts.json") ||
        s.endsWith(".telegram_vault_tracker.json")
      ) {
        return false;
      }
      return origExists(p);
    });

    const origWrite = fs.writeFileSync.bind(fs);
    const writeSpy = spyOn(fs, "writeFileSync").mockImplementation((p: any, data: any, opts?: any) => {
      if (String(p).includes(path.resolve(process.cwd(), "data"))) {
        throw erofsErr;
      }
      return origWrite(p, data, opts);
    });

    const snapDocs = [
      {
        id: "reel_web_01",
        data: () => ({
          title: "Interactive 3D Portfolio Engineering",
          category: "design",
          quadrant: "Facts",
          author: "creative_dev",
          tags: ["portfolio", "webgl", "focus"],
          summary: "Kinetic 3D portfolio architecture using Three.js and custom GLSL shaders.",
          actionableTakeaway: "Keep initial portfolio above-the-fold load under 1.5s.",
          sourceUrl: "https://instagram.com/reel/test123",
          telegramStreamUrl: "https://t.me/c/123/456",
        }),
      },
    ];
    const knowledgeSpy = spyOn(knowledgeCollection, "get").mockResolvedValue({
      empty: false,
      size: 1,
      docs: snapDocs,
    } as any);
    const graphDocSpy = spyOn(graphsCollection, "doc").mockReturnValue({
      set: async () => {
        throw new Error("Should not persist to Firestore during read-only search fallback");
      },
    } as any);

    try {
      const graph = await getOrLoadGraph(true);
      expect(graph.nodes.some((n) => n.id === "reel_web_01")).toBe(true);
      expect(fs.existsSync(tmpCachePath)).toBe(true);

      const searchRes = await searchGraph("portfolio", 5);
      expect(searchRes.nodes.length).toBeGreaterThan(0);

      const mcpRes = await executeFabricTool("fabric_search_knowledge", {
        query: "portfolio",
        limit: 5,
      });
      expect(mcpRes.isError).toBeUndefined();
      expect(mcpRes.content[0].text).toContain("Interactive 3D Portfolio Engineering");
      expect(mcpRes.content[0].text).toContain("https://t.me/c/123/456");
    } finally {
      existsSpy.mockRestore();
      writeSpy.mockRestore();
      knowledgeSpy.mockRestore();
      graphDocSpy.mockRestore();
    }
  });
});
