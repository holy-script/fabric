import fs from "fs";
import path from "path";

export interface StudyDeckQuestion {
  num: string;
  marks: string;
  type: string;
  text: string;
  options: string[];
  correct: string[];
  answer: string;
  source_paper: string;
}

export interface StudyDeckBank {
  title: string;
  questions: StudyDeckQuestion[];
}

export interface StudyDeck {
  id: string;
  bankKey: string;
  title: string;
  aliases: string[];
  sourcePath: string;
  notebookBundleFile?: string;
  tags: string[];
  examRules?: string;
}

const DEFAULT_STUDY_DECKS: StudyDeck[] = [
  {
    id: "cn",
    bankKey: "Computer_Networks",
    title: "Computer Networks",
    aliases: ["cn", "network", "networks", "computer_networks"],
    sourcePath: "data/iitm_prep/endterm_question_bank.json",
    notebookBundleFile: "data/iitm_prep/computer_networks_quiz1_master.md",
    tags: ["iitm", "systems", "networking"],
    examRules: "IITM BS End-Term (Weeks 1–12) active recall · Jan 10, 2027 (MCQ/MSQ/Numerical)",
  },
  {
    id: "csd",
    bankKey: "Computer_Systems_Design",
    title: "Computer Systems Design",
    aliases: ["csd", "system", "systems", "design", "computer_systems_design"],
    sourcePath: "data/iitm_prep/endterm_question_bank.json",
    notebookBundleFile: "data/iitm_prep/computer_systems_design_quiz1_master.md",
    tags: ["iitm", "systems", "architecture"],
    examRules: "IITM BS End-Term (Weeks 1–12) active recall · Jan 10, 2027 (MCQ/MSQ/Numerical)",
  },
  {
    id: "bdbn",
    bankKey: "BDBN",
    title: "Big Data & Biological Networks",
    aliases: ["bdbn", "bio", "bigdata", "biological", "networks_bio"],
    sourcePath: "data/iitm_prep/endterm_question_bank.json",
    notebookBundleFile: "data/iitm_prep/big_data_biological_networks_quiz1_master.md",
    tags: ["iitm", "bioinformatics", "graphs"],
    examRules: "IITM BS End-Term (Weeks 1–12) active recall · Jan 10, 2027 (MCQ/MSQ/Numerical)",
  },
  {
    id: "jlpt-n3",
    bankKey: "JLPT_N3",
    title: "Japanese JLPT N3 Core",
    aliases: ["jlpt", "jlpt-n3", "n3", "japanese", "jp"],
    sourcePath: "data/study_decks/jlpt_n3.json",
    tags: ["language", "japanese", "jlpt"],
    examRules: "Kanji, Grammar & Reading Comprehension starter deck",
  },
];

const JLPT_N3_STARTER_QUESTIONS: StudyDeckQuestion[] = [
  {
    num: "1",
    marks: "1",
    type: "MCQ",
    text: "次の文の（　）に入る最もよいものを一つ選びなさい。\n電車が（　）ので、次の電車を待つことにした。",
    options: ["A. 混んでいる", "B. 混んでみる", "C. 混んでおく", "D. 混んでしまう"],
    correct: ["A"],
    answer: "A. 混んでいる (Because the train is crowded, I decided to wait for the next one.)",
    source_paper: "JLPT N3 Starter",
  },
];

const REGISTRY_CONFIG_PATH = path.resolve(process.cwd(), "data/study_decks.json");
const FALLBACK_EXPANDED_BANK = "data/iitm_prep/quiz1_question_bank.json";
const FALLBACK_LEGACY_BANK = "data/notebooklm_sources/iitm_prep_questions.json";

/**
 * Pluggable registry for active-recall study decks (academic exams, language drills, custom decks).
 * Loads optional overrides from `data/study_decks.json` and falls back to built-in deck descriptors.
 */
export class StudyDeckRegistry {
  private decks: StudyDeck[];
  private sourceCache = new Map<string, Record<string, StudyDeckBank>>();

  constructor(decks?: StudyDeck[]) {
    this.decks = decks ?? this.loadConfiguredDecks();
  }

  private loadConfiguredDecks(): StudyDeck[] {
    if (fs.existsSync(REGISTRY_CONFIG_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(REGISTRY_CONFIG_PATH, "utf-8"));
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed as StudyDeck[];
        }
      } catch (e) {
        console.warn("[StudyDeckRegistry] Failed to parse data/study_decks.json, using defaults:", e);
      }
    }
    return [...DEFAULT_STUDY_DECKS];
  }

  listDecks(): StudyDeck[] {
    return [...this.decks];
  }

  resolveDeck(aliasOrId: string): StudyDeck | null {
    const clean = aliasOrId.trim().toLowerCase();
    if (!clean) return null;

    for (const deck of this.decks) {
      if (
        deck.id.toLowerCase() === clean ||
        deck.bankKey.toLowerCase() === clean ||
        deck.title.toLowerCase() === clean ||
        deck.aliases.some((a) => a.toLowerCase() === clean)
      ) {
        return deck;
      }
    }
    return null;
  }

  loadDeckQuestions(deckIdOrAlias: string): StudyDeckBank | null {
    const deck = this.resolveDeck(deckIdOrAlias);
    if (!deck) return null;

    const rawSource = this.readBankFile(deck.sourcePath);
    if (rawSource) {
      if (rawSource[deck.bankKey]) {
        return rawSource[deck.bankKey];
      }
      if (rawSource[deck.id]) {
        return rawSource[deck.id];
      }
    }

    // Legacy fallback if primary path missed IITM quiz bank
    if (deck.tags.includes("iitm")) {
      for (const fallbackRel of [FALLBACK_EXPANDED_BANK, FALLBACK_LEGACY_BANK]) {
        const fallback = this.readBankFile(fallbackRel);
        if (fallback?.[deck.bankKey]) {
          return fallback[deck.bankKey];
        }
      }
    }

    if (deck.id === "jlpt-n3") {
      return {
        title: deck.title,
        questions: [...JLPT_N3_STARTER_QUESTIONS],
      };
    }

    return {
      title: deck.title,
      questions: [],
    };
  }

  loadAllQuestionBanks(): Record<string, StudyDeckBank> {
    const combined: Record<string, StudyDeckBank> = {};
    for (const deck of this.decks) {
      const bank = this.loadDeckQuestions(deck.id);
      if (bank && bank.questions.length > 0) {
        combined[deck.bankKey] = bank;
      }
    }
    return combined;
  }

  clearCache(): void {
    this.sourceCache.clear();
  }

  private readBankFile(relOrAbsPath: string): Record<string, StudyDeckBank> | null {
    const resolved = path.isAbsolute(relOrAbsPath)
      ? relOrAbsPath
      : path.resolve(process.cwd(), relOrAbsPath);

    const cached = this.sourceCache.get(resolved);
    if (cached) return cached;

    if (!fs.existsSync(resolved)) {
      return null;
    }

    try {
      const parsed = JSON.parse(fs.readFileSync(resolved, "utf-8"));
      if (Array.isArray(parsed)) {
        const wrapped: Record<string, StudyDeckBank> = {
          default: { title: "Study Deck", questions: parsed },
        };
        this.sourceCache.set(resolved, wrapped);
        return wrapped;
      }
      if (parsed && typeof parsed === "object") {
        // Support both multi-subject map ({ Computer_Networks: { title, questions } }) and single-deck object ({ title, questions })
        if ("questions" in parsed && Array.isArray((parsed as StudyDeckBank).questions)) {
          const single = parsed as StudyDeckBank;
          const wrapped: Record<string, StudyDeckBank> = {
            [single.title || "default"]: single,
          };
          this.sourceCache.set(resolved, wrapped);
          return wrapped;
        }
        this.sourceCache.set(resolved, parsed as Record<string, StudyDeckBank>);
        return parsed as Record<string, StudyDeckBank>;
      }
    } catch (e) {
      console.warn(`[StudyDeckRegistry] Failed to read ${resolved}:`, e);
    }

    return null;
  }
}

export const defaultStudyDeckRegistry = new StudyDeckRegistry();
