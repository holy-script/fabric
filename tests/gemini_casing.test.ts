import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { executeFabricTool, type ExecuteFabricToolContext } from "../src/mcp/tools.js";

describe("Gemini Natural Language & Casing Resilience QC Suite", () => {
  let tempDir = "";
  let toolCtx: ExecuteFabricToolContext = {};

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-gemini-casing-"));
    toolCtx = {
      memoryStoreOptions: {
        filePath: path.join(tempDir, "records.json"),
        skipFirestore: true,
      },
    };
    await executeFabricTool(
      "fabric_memory_write",
      {
        domain: "vitality",
        key: "new_room_meal_prep",
        title: "New Room Meal Prep",
        content: "Seeded meal prep plan for casing test.",
        type: "plan",
      },
      toolCtx
    );
  });

  afterAll(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("1. Accepts Gemini-style capitalized parameters with spaces in fabric_memory_write", async () => {
    const result = await executeFabricTool(
      "fabric_memory_write",
      {
        Domain: "vitality",
        Key: `gemini_casing_test_${Date.now()}`,
        Title: "High-Protein Indian Lentil & Dal Soup Recipes",
        Type: "plan",
        Content: "1. Instant Roasted Lentil Soup Premix\n2. Light Moong & Garlic Dal Soup\n3. Spiced Masoor Dal Soup",
        "Source urls": ["https://share.gemini.google/pCgVjFqebHKG"],
        "Sync to notion": false,
      },
      toolCtx
    );

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(result.content[0].text).toContain("vitality");
  });

  it("2. Auto-generates key and title if omitted by model in fabric_memory_write", async () => {
    const result = await executeFabricTool(
      "fabric_memory_write",
      {
        Domain: "vitality",
        Content: "## Sunday Batch Prep Routine\nBoil kala chana, soak rajma, chop cucumbers.",
      },
      toolCtx
    );

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(result.content[0].text).toContain("Sunday Batch Prep Routine");
  });

  it("3. Accepts capitalized Domain, Limit, Key in fabric_memory_read", async () => {
    const result = await executeFabricTool(
      "fabric_memory_read",
      {
        Domain: "vitality",
        Limit: "10",
        Key: "new_room_meal_prep",
      },
      toolCtx
    );

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric OS Working Memory");
    expect(result.content[0].text).toContain("new_room_meal_prep");
  });

  it("4. Accepts stringified limit and search alias in fabric_search_knowledge", async () => {
    const result = await executeFabricTool(
      "fabric_search_knowledge",
      {
        search: "dal soup protein",
        Limit: "5",
      },
      toolCtx
    );

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Found");
  });

  it("5. Supports Delete action in fabric_memory_write for full CRUD control", async () => {
    const delKey = `crud_del_test_${Date.now()}`;
    // C - Create
    await executeFabricTool(
      "fabric_memory_write",
      {
        domain: "vitality",
        key: delKey,
        title: "Temporary Meal Prep Note",
        content: "Temporary note to test delete action.",
        type: "plan",
      },
      toolCtx
    );

    // R - Read
    const read1 = await executeFabricTool(
      "fabric_memory_read",
      {
        domain: "vitality",
        key: delKey,
      },
      toolCtx
    );
    expect(read1.content[0].text).toContain("Temporary Meal Prep Note");

    // D - Delete
    const delRes = await executeFabricTool(
      "fabric_memory_write",
      {
        action: "delete",
        domain: "vitality",
        key: delKey,
      },
      toolCtx
    );
    expect(delRes.isError).toBeFalsy();
    expect(delRes.content[0].text).toContain("Fabric Memory Deleted Successfully");

    // Verify it is no longer returned in active memory read
    const read2 = await executeFabricTool(
      "fabric_memory_read",
      {
        domain: "vitality",
        key: delKey,
      },
      toolCtx
    );
    expect(read2.content[0].text).toContain("No active memory records found");
  });
});
