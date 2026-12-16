import { z } from "zod";
import type { TaskType } from "@config/exam";
import { countWords, hashString, normalise, rangeIssue, shuffle } from "../text";
import type { BuiltItem, TaskDefinition } from "../types";

/** Shared multiple-choice machinery for Read in Daily Life and Read an Academic Passage. */

export const McqQuestionGen = (types: readonly [string, ...string[]]) =>
  z.object({
    type: z.enum(types),
    stem: z.string().describe("The question. For vocabulary questions quote the word exactly as in the text."),
    quoted_word: z
      .string()
      .describe('For vocabulary-in-context questions: the exact word/phrase from the text; otherwise ""'),
    options: z.array(z.string()).describe("Exactly 4 answer options, similar in length and style, no 'all/none of the above'"),
    correct_index: z.number().int().describe("0-based index of the single correct option"),
    explanation: z.string().describe("Why the correct option is right, citing the text"),
    distractor_notes: z.array(z.string()).describe("For each WRONG option (in order), one sentence on why it is wrong"),
  });

export const McqQuestion = z.object({
  id: z.number().int(),
  type: z.string(),
  stem: z.string(),
  quoted_word: z.string(),
  options: z.array(z.string()).length(4),
});
export const McqContent = z.object({
  title: z.string(),
  genre: z.string().optional(),
  text: z.string(),
  questions: z.array(McqQuestion),
});
export const McqKey = z.object({ answers: z.array(z.number().int().min(0).max(3)) });
export const McqExplanation = z.object({
  questions: z.array(z.object({ id: z.number().int(), why_correct: z.string(), why_wrong: z.array(z.string()) })),
});
export type McqContent = z.infer<typeof McqContent>;
export type McqKey = z.infer<typeof McqKey>;
export type McqExplanation = z.infer<typeof McqExplanation>;

export const McqBlind = z.object({
  answers: z
    .array(
      z.object({
        question: z.number().int().describe("Question number, starting at 1"),
        chosen_index: z.number().int().describe("0-based index of the option you choose"),
        confidence: z.enum(["certain", "likely", "unsure"]),
        second_defensible_index: z
          .number()
          .int()
          .describe("If another option could also be defended as correct, its 0-based index; otherwise -1"),
      }),
    )
    .describe("One entry per question, in order"),
});
export type McqBlind = z.infer<typeof McqBlind>;

interface McqGenBase {
  title: string;
  text: string;
  questions: {
    type: string;
    stem: string;
    quoted_word: string;
    options: string[];
    correct_index: number;
    explanation: string;
    distractor_notes: string[];
  }[];
}

export interface McqRules {
  taskType: TaskType;
  textWords: [number, number];
  questions: [number, number];
  /** Question types that must appear at least once. */
  requiredTypes?: string[];
  minDistinctTypes?: number;
  genreOf?: (g: McqGenBase) => string | undefined;
}

const BANNED_OPTIONS = /^(all|none|both) of the (above|options)|^[a-d] and [a-d]$/i;

export function mcqTask<G extends McqGenBase>(genSchema: z.ZodType<G>, rules: McqRules): TaskDefinition<G, McqBlind> {
  return {
    taskType: rules.taskType,
    section: "reading",
    genSchema,
    blindSchema: McqBlind,
    objective: true,

    formatCheck(g) {
      const issues: string[] = [];
      const r = rangeIssue("text length (words)", countWords(g.text), rules.textWords[0], rules.textWords[1]);
      if (r) issues.push(r);
      const q = rangeIssue("number of questions", g.questions.length, rules.questions[0], rules.questions[1]);
      if (q) issues.push(q);
      g.questions.forEach((x, i) => {
        const n = i + 1;
        if (x.options.length !== 4) issues.push(`Q${n} has ${x.options.length} options (expected 4)`);
        if (x.correct_index < 0 || x.correct_index > 3) issues.push(`Q${n} correct_index out of range`);
        const norm = x.options.map(normalise);
        if (new Set(norm).size !== norm.length) issues.push(`Q${n} has duplicate options`);
        if (x.options.some((o) => BANNED_OPTIONS.test(o.trim()))) issues.push(`Q${n} uses an "all/none of the above" option`);
        if (x.distractor_notes.length !== 3) issues.push(`Q${n} needs 3 distractor notes`);
        if (x.type === "vocabulary_in_context" || x.type === "vocabulary") {
          if (!x.quoted_word) issues.push(`Q${n} vocabulary question without quoted_word`);
          else if (!g.text.toLowerCase().includes(x.quoted_word.toLowerCase()))
            issues.push(`Q${n} quoted word "${x.quoted_word}" not found in the text`);
        }
        const lens = x.options.map((o) => o.length);
        const correctLen = lens[x.correct_index] ?? 0;
        const others = lens.filter((_, j) => j !== x.correct_index);
        if (others.length && correctLen > 1.8 * Math.max(...others) && correctLen > 40)
          issues.push(`Q${n} correct option is much longer than the distractors (length cue)`);
      });
      for (const t of rules.requiredTypes ?? [])
        if (!g.questions.some((x) => x.type === t)) issues.push(`missing a ${t} question`);
      if (rules.minDistinctTypes && new Set(g.questions.map((x) => x.type)).size < rules.minDistinctTypes)
        issues.push(`questions should cover at least ${rules.minDistinctTypes} different types`);
      return issues;
    },

    build(g, seed) {
      const { questions, answers, expl } = buildQuestions(g.questions, seed);
      const content: McqContent = { title: g.title, genre: rules.genreOf?.(g), text: g.text, questions };
      return {
        content,
        answer_key: { answers } satisfies McqKey,
        explanation: { questions: expl } satisfies McqExplanation,
        dedupText: `${g.title}\n${g.text}`,
      };
    },

    blindView(built: BuiltItem) {
      const c = built.content as McqContent;
      return {
        ...(c.genre ? { genre: c.genre } : {}),
        title: c.title,
        text: c.text,
        questions: c.questions.map((q, i) => ({
          number: i + 1,
          question: q.stem,
          options: q.options.map((o, j) => ({ index: j, text: o })),
        })),
      };
    },

    compareBlind: (built, blind) => compareMcqBlind((built.answer_key as McqKey).answers, blind),
    trim: { min: rules.questions[0], keepFirst: !!rules.requiredTypes?.includes("main_idea") },
  };
}

export interface McqQuestionInput {
  type: string;
  stem: string;
  quoted_word: string;
  options: string[];
  correct_index: number;
  explanation: string;
  distractor_notes: string[];
}

/** Shuffles options (key position carries no bias) and aligns explanations. Shared by reading and listening. */
export function buildQuestions(qs: McqQuestionInput[], seed: number) {
  const questions: McqContent["questions"] = [];
  const answers: number[] = [];
  const expl: McqExplanation["questions"] = [];
  qs.forEach((x, id) => {
    const order = shuffle([0, 1, 2, 3], seed + id * 7919 + hashString(x.stem));
    const wrongNotes = new Map<number, string>();
    let w = 0;
    x.options.forEach((_, j) => {
      if (j !== x.correct_index) wrongNotes.set(j, x.distractor_notes[w++] ?? "");
    });
    questions.push({ id, type: x.type, stem: x.stem, quoted_word: x.quoted_word, options: order.map((j) => x.options[j]) });
    answers.push(order.indexOf(x.correct_index));
    expl.push({
      id,
      why_correct: x.explanation,
      why_wrong: order.map((j) => (j === x.correct_index ? "" : (wrongNotes.get(j) ?? ""))),
    });
  });
  return { questions, answers, expl };
}

/** Option-level checks shared by reading and listening MCQs. */
export function mcqOptionIssues(qs: McqQuestionInput[]): string[] {
  const issues: string[] = [];
  qs.forEach((x, i) => {
    const n = i + 1;
    if (x.options.length !== 4) issues.push(`Q${n} has ${x.options.length} options (expected 4)`);
    if (x.correct_index < 0 || x.correct_index > 3) issues.push(`Q${n} correct_index out of range`);
    const norm = x.options.map(normalise);
    if (new Set(norm).size !== norm.length) issues.push(`Q${n} has duplicate options`);
    if (x.options.some((o) => BANNED_OPTIONS.test(o.trim()))) issues.push(`Q${n} uses an "all/none of the above" option`);
    if (x.distractor_notes.length !== 3) issues.push(`Q${n} needs 3 distractor notes`);
    const lens = x.options.map((o) => o.length);
    const correctLen = lens[x.correct_index] ?? 0;
    const others = lens.filter((_, j) => j !== x.correct_index);
    if (others.length && correctLen > 1.8 * Math.max(...others) && correctLen > 40)
      issues.push(`Q${n} correct option is much longer than the distractors (length cue)`);
  });
  return issues;
}

export function compareMcqBlind(key: number[], blind: McqBlind) {
  const issues: string[] = [];
  if (blind.answers.length !== key.length) issues.push(`validator answered ${blind.answers.length} of ${key.length} questions`);
  key.forEach((k, i) => {
    const a = blind.answers[i];
    if (!a) return;
    if (a.chosen_index !== k) issues.push(`Q${i + 1}: key ${k}, blind solver chose ${a.chosen_index}`);
    else if (a.second_defensible_index >= 0 && a.second_defensible_index !== k)
      issues.push(`Q${i + 1}: option ${a.second_defensible_index} is also defensible`);
    if (a.confidence === "unsure") issues.push(`Q${i + 1}: blind solver unsure`);
  });
  return { match: issues.length === 0, issues };
}

// ------------------------------------------------------------ Read in Daily Life
const DAILY_GENRES = ["email", "notice", "schedule", "menu", "social_post", "form"] as const;
const DAILY_TYPES = ["detail", "inference", "purpose", "vocabulary_in_context", "main_idea"] as const;

export const DailyGen = z.object({
  genre: z.enum(DAILY_GENRES),
  title: z.string().describe("Heading/subject line as it would appear on the real text"),
  text: z
    .string()
    .describe(
      "The real-world text, 40–150 words. Use line breaks as the genre needs (e.g. schedule lines, menu items, form fields). No markdown tables.",
    ),
  questions: z.array(McqQuestionGen(DAILY_TYPES)).describe("2 or 3 questions"),
});

export const readDailyLife = mcqTask(DailyGen, {
  taskType: "read_daily_life",
  textWords: [35, 160],
  questions: [2, 3],
  minDistinctTypes: 2,
  genreOf: (g) => (g as z.infer<typeof DailyGen>).genre,
});

// ------------------------------------------------------------ Read an Academic Passage
const ACADEMIC_TYPES = ["main_idea", "detail", "inference", "vocabulary_in_context", "author_purpose"] as const;

export const AcademicGen = z.object({
  title: z.string(),
  text: z.string().describe("University-style expository passage, 150–250 words, 2–3 paragraphs separated by a blank line"),
  questions: z.array(McqQuestionGen(ACADEMIC_TYPES)).describe("4 to 6 questions, first one main_idea"),
});

export const readAcademicPassage = mcqTask(AcademicGen, {
  taskType: "read_academic_passage",
  textWords: [140, 260],
  questions: [4, 6],
  requiredTypes: ["main_idea"],
  minDistinctTypes: 4,
});
