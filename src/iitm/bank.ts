import {
  defaultStudyDeckRegistry,
  type StudyDeckBank,
  type StudyDeckQuestion,
} from "../modules/study-decks/registry.js";

export type PrepQuestion = StudyDeckQuestion;
export type SubjectBank = StudyDeckBank;
export type QuestionBank = Record<string, SubjectBank>;

let cachedBank: QuestionBank | null = null;

/**
 * Loads study question banks through the pluggable StudyDeckRegistry.
 * Preserves the legacy SubjectBank map shape keyed by deck bankKey.
 */
export function loadQuestionBank(): QuestionBank {
  if (cachedBank) return cachedBank;
  cachedBank = defaultStudyDeckRegistry.loadAllQuestionBanks();
  return cachedBank;
}
