import { describe, it, expect } from "bun:test";
import { executeFabricTool } from "../src/mcp/tools.js";

describe("Gemini Natural Language & Casing Resilience QC Suite", () => {
  it("1. Accepts Gemini-style capitalized parameters with spaces in fabric_memory_write", async () => {
    const result = await executeFabricTool("fabric_memory_write", {
      Domain: "vitality",
      Key: `gemini_casing_test_${Date.now()}`,
      Title: "High-Protein Indian Lentil & Dal Soup Recipes",
      Type: "plan",
      Content: "1. Instant Roasted Lentil Soup Premix\n2. Light Moong & Garlic Dal Soup\n3. Spiced Masoor Dal Soup",
      "Source urls": ["https://share.gemini.google/pCgVjFqebHKG"],
      "Sync to notion": false,
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(result.content[0].text).toContain("vitality");
  });

  it("2. Auto-generates key and title if omitted by model in fabric_memory_write", async () => {
    const result = await executeFabricTool("fabric_memory_write", {
      Domain: "vitality",
      Content: "## Sunday Batch Prep Routine\nBoil kala chana, soak rajma, chop cucumbers.",
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric Memory Updated Successfully");
    expect(result.content[0].text).toContain("Sunday Batch Prep Routine");
  });

  it("3. Accepts capitalized Domain, Limit, Key in fabric_memory_read", async () => {
    const result = await executeFabricTool("fabric_memory_read", {
      Domain: "vitality",
      Limit: "10",
      Key: "new_room_meal_prep",
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Fabric OS Working Memory");
    expect(result.content[0].text).toContain("new_room_meal_prep");
  });

  it("4. Accepts stringified limit and search alias in fabric_search_knowledge", async () => {
    const result = await executeFabricTool("fabric_search_knowledge", {
      search: "dal soup protein",
      Limit: "5",
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Found");
  });
});
