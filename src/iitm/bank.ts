import fs from "fs";
import path from "path";

export interface PrepQuestion {
  num: string;
  marks: string;
  type: string;
  text: string;
  options: string[];
  correct: string[];
  answer: string;
  source_paper: string;
}

export interface SubjectBank {
  title: string;
  questions: PrepQuestion[];
}

export type QuestionBank = Record<string, SubjectBank>;

const BANK_PATH = path.resolve(process.cwd(), "data/notebooklm_sources/iitm_prep_questions.json");
const EXPANDED_BANK_PATH = path.resolve(process.cwd(), "data/iitm_prep/quiz1_question_bank.json");

let cachedBank: QuestionBank | null = null;

export function loadQuestionBank(): QuestionBank {
  if (cachedBank) return cachedBank;
  try {
    if (fs.existsSync(BANK_PATH)) {
      const raw = fs.readFileSync(BANK_PATH, "utf-8");
      cachedBank = JSON.parse(raw);
      return cachedBank!;
    } else if (fs.existsSync(EXPANDED_BANK_PATH)) {
      const raw = fs.readFileSync(EXPANDED_BANK_PATH, "utf-8");
      cachedBank = JSON.parse(raw);
      return cachedBank!;
    }
  } catch (err) {
    console.error("Failed to load IITM question bank:", err);
  }
  return {};
}
