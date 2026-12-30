import { describe, it, expect } from "bun:test";
import { defaultStudyDeckRegistry } from "../src/modules/study-decks/registry.js";

describe("IITM BS End-Term (Weeks 1–12) Study Deck Integration", () => {
  it("loads verified End-Term questions for cn, csd, and bdbn", () => {
    defaultStudyDeckRegistry.clearCache();

    const cn = defaultStudyDeckRegistry.loadDeckQuestions("cn");
    const csd = defaultStudyDeckRegistry.loadDeckQuestions("csd");
    const bdbn = defaultStudyDeckRegistry.loadDeckQuestions("bdbn");

    expect(cn).not.toBeNull();
    expect(csd).not.toBeNull();
    expect(bdbn).not.toBeNull();

    expect(cn!.title).toContain("End-Term");
    expect(csd!.title).toContain("End-Term");
    expect(bdbn!.title).toContain("End-Term");

    expect(cn!.questions.length).toBeGreaterThanOrEqual(50);
    expect(csd!.questions.length).toBeGreaterThanOrEqual(45);
    expect(bdbn!.questions.length).toBeGreaterThanOrEqual(60);

    for (const bank of [cn!, csd!, bdbn!]) {
      for (const q of bank.questions) {
        expect(typeof q.text).toBe("string");
        expect(q.text.trim().length).toBeGreaterThan(0);
        expect(typeof q.answer).toBe("string");
        expect(q.answer.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("loadAllQuestionBanks loads all 3 End-Term subjects without falling back to legacy Quiz 1 bank", () => {
    defaultStudyDeckRegistry.clearCache();
    const all = defaultStudyDeckRegistry.loadAllQuestionBanks();

    for (const key of ["Computer_Networks", "Computer_Systems_Design", "BDBN"] as const) {
      expect(all[key]).toBeDefined();
      expect(all[key].title).toContain("End-Term");
      expect(all[key].questions.length).toBeGreaterThan(0);
    }

    expect(all.Computer_Networks.questions.length).toBeGreaterThanOrEqual(50);
    expect(all.Computer_Systems_Design.questions.length).toBeGreaterThanOrEqual(45);
    expect(all.BDBN.questions.length).toBeGreaterThanOrEqual(60);
  });
});
