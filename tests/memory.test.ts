import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  writeMemoryRecord,
  readMemoryRecords,
  loadLocalMemories,
  type MemoryStoreOptions,
} from "../src/db/memory.js";

describe("Fabric OS — Working State Memory (RAM vs Disk) & Deduplication Suite", () => {
  const TEST_KEY = `new_room_meal_prep_${Date.now()}`;
  const CSD_KEY = `iitm_csd_cache_notes_${Date.now()}`;
  let tempDir = "";
  let storeOpts: MemoryStoreOptions = {};

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-memory-test-"));
    storeOpts = {
      filePath: path.join(tempDir, "records.json"),
      skipFirestore: true,
    };
  });

  afterAll(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("1. Writes initial atomic memory record with version 1", async () => {
    const res = await writeMemoryRecord(
      {
        domain: "vitality",
        key: TEST_KEY,
        title: "New Room High-Protein & High-Fiber Meal Prep Protocol",
        content: "- Lentil & kale soup base\n- Chickpea high-fiber salads\n- Boiled eggs & Greek yogurt",
        type: "plan",
        source_urls: ["https://example.com/nutrition"],
      },
      storeOpts
    );

    expect(res.record).toBeDefined();
    expect(res.record.domain).toBe("vitality");
    expect(res.record.key).toBe(TEST_KEY);
    expect(res.record.version).toBe(1);
    expect(res.record.isSuperseded).toBe(false);
    expect(res.supersededPrevious).toBe(false);
  });

  it("2. Supersedes existing active record on same (domain, key) and increments version to 2", async () => {
    // Write an updated plan for the exact same domain + key
    const res2 = await writeMemoryRecord(
      {
        domain: "vitality",
        key: TEST_KEY,
        title: "New Room High-Protein & High-Fiber Meal Prep Protocol v2 (Updated with Grocery List)",
        content: "Added tofu, edamame, and glass airtight meal prep containers.",
        type: "plan",
      },
      storeOpts
    );

    expect(res2.record.version).toBe(2);
    expect(res2.record.isSuperseded).toBe(false);
    expect(res2.supersededPrevious).toBe(true);
    expect(res2.previousVersion).toBe(1);

    // Verify local storage has 2 records, but only v2 is active
    const all = await loadLocalMemories(storeOpts);
    const matches = all.filter((r) => r.domain === "vitality" && r.key === TEST_KEY);
    expect(matches.length).toBe(2);

    const v1 = matches.find((r) => r.version === 1);
    const v2 = matches.find((r) => r.version === 2);

    expect(v1?.isSuperseded).toBe(true);
    expect(v1?.supersededAt).toBeDefined();
    expect(v2?.isSuperseded).toBe(false);
  });

  it("3. readMemoryRecords returns only active records, filtering out superseded ones", async () => {
    const activePlans = await readMemoryRecords(
      {
        domain: "vitality",
        type: "plan",
      },
      storeOpts
    );

    const matching = activePlans.filter((r) => r.key === TEST_KEY);
    expect(matching.length).toBe(1);
    expect(matching[0].version).toBe(2);
    expect(matching[0].content).toContain("airtight meal prep containers");
  });

  it("4. Filters correctly by query keywords across content and title", async () => {
    const results = await readMemoryRecords(
      {
        query: "edamame",
      },
      storeOpts
    );

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results.some((r) => r.key === TEST_KEY)).toBe(true);
  });

  it("5. Supports multiple domains (ops, study, business, research, vitality, core)", async () => {
    await writeMemoryRecord(
      {
        domain: "study",
        key: CSD_KEY,
        title: "Computer Systems Design — Cache Associativity",
        content: "Direct mapped vs 4-way set associative cache miss penalty analysis.",
        type: "fact",
      },
      storeOpts
    );

    const studyRecords = await readMemoryRecords({ domain: "study" }, storeOpts);
    expect(studyRecords.some((r) => r.key === CSD_KEY)).toBe(true);

    const vitalityRecords = await readMemoryRecords({ domain: "vitality" }, storeOpts);
    expect(vitalityRecords.some((r) => r.key === CSD_KEY)).toBe(false);
  });

  it("6. Deletes/archives a memory record and removes it from active queries", async () => {
    const toDeleteKey = `temp_delete_${Date.now()}`;
    await writeMemoryRecord(
      {
        domain: "ops",
        key: toDeleteKey,
        title: "Temporary Docker Cleanup Task",
        content: "Run docker system prune -af to clear cache.",
        type: "plan",
      },
      storeOpts
    );

    // Verify it is readable
    const before = await readMemoryRecords({ domain: "ops", key: toDeleteKey }, storeOpts);
    expect(before.length).toBe(1);

    // Delete it
    const { deleteMemoryRecord } = await import("../src/db/memory.js");
    const delResult = await deleteMemoryRecord({ domain: "ops", key: toDeleteKey }, storeOpts);
    expect(delResult.deleted).toBe(true);

    // Verify it is no longer returned in active records
    const after = await readMemoryRecords({ domain: "ops", key: toDeleteKey }, storeOpts);
    expect(after.length).toBe(0);
  });
});
