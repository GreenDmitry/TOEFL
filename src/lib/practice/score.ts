/**
 * Deterministic scoring for objective items (plan §4.2) and the error
 * categories that feed the error log / weak spots (plan §4.4).
 * Pure functions: shared by the practice UI and tests.
 */
import { checkCtwAnswer, type CtwKey } from "@/lib/bank/tasks/complete-the-words";
import { checkBasOrder, type BasKey } from "@/lib/bank/tasks/build-a-sentence";
import type { McqContent, McqKey } from "@/lib/bank/tasks/mcq";

export interface ObjectiveScore {
  correct: number;
  total: number;
  /** per question / blank: true = right */
  marks: boolean[];
  /** error categories for every wrong mark */
  errors: { category: string; detail: Record<string, unknown> }[];
}

export function scoreCtw(
  key: CtwKey,
  inputs: string[],
  categories: { id: number; category: string }[],
): ObjectiveScore {
  const marks = key.blanks.map((b, i) => checkCtwAnswer(b, inputs[i] ?? ""));
  const errors = key.blanks.flatMap((b, i) =>
    marks[i]
      ? []
      : [
          {
            category: `ctw_${categories.find((c) => c.id === b.id)?.category ?? "vocabulary"}`,
            detail: { blank: i + 1, expected: b.word, given: inputs[i] ?? "" },
          },
        ],
  );
  return { correct: marks.filter(Boolean).length, total: marks.length, marks, errors };
}

export function scoreMcq(content: McqContent, key: McqKey, answers: (number | null)[]): ObjectiveScore {
  const marks = key.answers.map((k, i) => answers[i] === k);
  const errors = content.questions.flatMap((q, i) =>
    marks[i] ? [] : [{ category: q.type, detail: { question: i + 1, stem: q.stem, expected: key.answers[i], given: answers[i] } }],
  );
  return { correct: marks.filter(Boolean).length, total: marks.length, marks, errors };
}

/** Listening MCQs: same scoring; error categories prefixed so they don't mix with reading. */
export function scoreListening(
  content: { questions: { type: string; stem: string }[] },
  key: McqKey,
  answers: (number | null)[],
): ObjectiveScore {
  const marks = key.answers.map((k, i) => answers[i] === k);
  const errors = content.questions.flatMap((q, i) =>
    marks[i] ? [] : [{ category: `listen_${q.type}`, detail: { question: i + 1, stem: q.stem, expected: key.answers[i], given: answers[i] } }],
  );
  return { correct: marks.filter(Boolean).length, total: marks.length, marks, errors };
}

export function scoreBas(key: BasKey, order: number[], focus: string): ObjectiveScore {
  const ok = checkBasOrder(key, order);
  return {
    correct: ok ? 1 : 0,
    total: 1,
    marks: [ok],
    errors: ok ? [] : [{ category: "word_order", detail: { focus, expected: key.sentence, given_order: order } }],
  };
}

/** Human labels for error categories (weak-spots view). */
export const CATEGORY_LABELS: Record<string, string> = {
  ctw_function_word: "Function words & connectors",
  ctw_collocation: "Collocations",
  ctw_morphology: "Word formation",
  ctw_vocabulary: "Vocabulary (Complete the Words)",
  main_idea: "Main idea",
  detail: "Detail questions",
  inference: "Inference",
  vocabulary_in_context: "Vocabulary in context",
  author_purpose: "Author's purpose",
  purpose: "Purpose of a text",
  word_order: "Word order (Build a Sentence)",
  listen_pragmatics: "Pragmatics & responses (listening)",
  listen_main_idea: "Main idea (listening)",
  listen_detail: "Key details (listening)",
  listen_inference: "Inference (listening)",
  listen_speaker_purpose: "Speaker's purpose (listening)",
  listen_attitude: "Speaker's attitude (listening)",
  writing_article: "Articles (writing)",
  writing_verb_tense: "Verb tenses (writing)",
  writing_subject_verb_agreement: "Subject–verb agreement",
  writing_preposition: "Prepositions",
  writing_word_choice: "Word choice",
  writing_collocation: "Collocations (writing)",
  writing_word_form: "Word forms (writing)",
  writing_plural: "Plurals",
  writing_spelling: "Spelling",
  writing_punctuation: "Punctuation",
  writing_sentence_structure: "Sentence structure",
  writing_register: "Register & tone",
  writing_cohesion: "Cohesion & linking",
  writing_other: "Other writing errors",
  speaking_repeat: "Repeating sentences (Listen and Repeat)",
  speaking_article: "Articles (speaking)",
  speaking_verb_tense: "Verb tenses (speaking)",
  speaking_subject_verb_agreement: "Subject–verb agreement (speaking)",
  speaking_preposition: "Prepositions (speaking)",
  speaking_word_choice: "Word choice (speaking)",
  speaking_collocation: "Collocations (speaking)",
  speaking_word_form: "Word forms (speaking)",
  speaking_plural: "Plurals (speaking)",
  speaking_sentence_structure: "Sentence structure (speaking)",
  speaking_register: "Register (speaking)",
  speaking_cohesion: "Linking ideas (speaking)",
  speaking_other: "Other speaking errors",
};

export const categoryLabel = (c: string) => CATEGORY_LABELS[c] ?? c.replace(/_/g, " ");
