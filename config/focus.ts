/**
 * Targeted drills for weak spots (plan §4.4): for every error category, which
 * task type trains it, how relevant a bank item is, and what the generator is
 * told when a focused item has to be created.
 */
import type { TaskType } from "./exam";

export interface FocusSpec {
  label: string;
  /** Task type used to drill this category (null = the task type where the errors happened). */
  taskType: TaskType | null;
  /** Extra instruction for the item generator. */
  instruction: string;
  /** How well a bank item trains this category; items below `minScore` are not offered. */
  score: (item: { task_type: string; content: unknown; explanation: unknown }) => number;
  minScore: number;
}

type Blanks = { blanks?: { category?: string }[] };
type Questions = { questions?: { type?: string }[] };
type Focus = { focus?: string };

const ctwCount = (cat: string) => (i: { explanation: unknown }) =>
  ((i.explanation as Blanks)?.blanks ?? []).filter((b) => b.category === cat).length;
const mcqCount = (type: string) => (i: { content: unknown }) =>
  ((i.content as Questions)?.questions ?? []).filter((q) => q.type === type).length;
const basMatches = (re: RegExp) => (i: { explanation: unknown }) => (re.test((i.explanation as Focus)?.focus ?? "") ? 1 : 0);
const always = () => 1;

const ctw = (cat: string, label: string, what: string): FocusSpec => ({
  label,
  taskType: "complete_the_words",
  // The app truncates every second word, so steer the WRITING: dense use of the target feature.
  instruction: `FOCUS: write the paragraph so that it is dense in ${what}, spread evenly after the first sentence (about every second word is truncated, so many of them become blanks). Keep the other format rules.`,
  score: ctwCount(cat),
  minScore: 3,
});

const mcq = (type: string, label: string, what: string): FocusSpec => ({
  label,
  taskType: null,
  instruction: `FOCUS: at least half of the questions must be ${type} questions — ${what}. Keep the required question types.`,
  score: mcqCount(type),
  minScore: 1,
});

const bas = (label: string, what: string, re: RegExp): FocusSpec => ({
  label,
  taskType: "build_a_sentence",
  instruction: `FOCUS: the reply must test ${what}; the distractor should be the typical learner error for this point.`,
  score: basMatches(re),
  minScore: 1,
});

export const FOCUS_SPECS: Record<string, FocusSpec> = {
  // Complete the Words categories
  ctw_function_word: ctw("function_word", "Function words & connectors", "connectors, prepositions, pronouns and conjunctions such as whereas, despite, which, therefore"),
  ctw_collocation: ctw("collocation", "Collocations", "fixed word partnerships such as depend ON, play a ROLE, in RETURN"),
  ctw_morphology: ctw("morphology", "Word formation", "derived and inflected forms: -ly, -tion, -ive, -ness, plurals and tense endings"),
  ctw_vocabulary: ctw("vocabulary", "Vocabulary", "precise academic vocabulary that only one word fits"),

  // Reading question types
  main_idea: mcq("main_idea", "Main idea", "distinguish the central point from secondary details"),
  detail: mcq("detail", "Detail questions", "locate and paraphrase specific information"),
  inference: mcq("inference", "Inference", "combine two pieces of information or draw a supported conclusion"),
  vocabulary_in_context: mcq("vocabulary_in_context", "Vocabulary in context", "the meaning of a word as used in this text"),
  author_purpose: mcq("author_purpose", "Author's purpose", "why the writer includes a specific example or detail"),
  purpose: mcq("purpose", "Purpose of a text", "why the text was written or what it asks the reader to do"),

  // Listening (drilled in the listening task type where the errors happened)
  listen_pragmatics: {
    label: "Pragmatics & responses",
    taskType: "listen_choose_response",
    instruction: "FOCUS: an indirect or idiomatic line whose appropriate reply depends on its function, not its words.",
    score: () => 1,
    minScore: 1,
  },
  listen_main_idea: mcq("main_idea", "Main idea (listening)", "the purpose or main point of what is heard"),
  listen_detail: mcq("detail", "Key details (listening)", "details the speaker emphasises or repeats"),
  listen_inference: mcq("inference", "Inference (listening)", "what the speaker implies or what will happen next"),
  listen_speaker_purpose: mcq("speaker_purpose", "Speaker's purpose", "why the speaker says something or mentions an example"),
  listen_attitude: mcq("attitude", "Speaker's attitude", "the speaker's opinion or feeling shown by word choice"),

  // Build a Sentence
  word_order: {
    label: "Word order",
    taskType: "build_a_sentence",
    instruction: "FOCUS: word order in complex sentences (embedded questions, inversion, adverb placement).",
    score: always,
    minScore: 1,
  },

  // Writing errors → the exercise that trains them best
  writing_article: bas("Articles", "article use (a / an / the / zero article)", /article|determiner|\bthe\b/i),
  writing_verb_tense: bas("Verb tenses", "verb tense and aspect (e.g. present perfect vs past simple)", /tense|aspect|perfect|past|auxiliar/i),
  writing_subject_verb_agreement: bas("Subject–verb agreement", "subject–verb agreement", /agreement|singular|plural|auxiliar/i),
  writing_sentence_structure: bas("Sentence structure", "sentence structure (relative clauses, embedded questions, inversion)", /clause|embedded|inversion|order|relative/i),
  writing_preposition: ctw("function_word", "Prepositions", "prepositions (between, through, during, despite, towards, among)"),
  writing_cohesion: ctw("function_word", "Cohesion & linking", "linking words and connectors (however, whereas, therefore, although, moreover)"),
  writing_word_form: ctw("morphology", "Word forms", "word forms: noun/verb/adjective/adverb derivations"),
  writing_plural: ctw("morphology", "Plurals", "plural and irregular noun forms"),
  writing_collocation: ctw("collocation", "Collocations", "fixed word partnerships"),
  writing_word_choice: ctw("vocabulary", "Word choice", "precise word choice"),
  writing_spelling: ctw("vocabulary", "Spelling", "commonly misspelled academic words"),
  writing_register: {
    label: "Register & tone",
    taskType: "write_email",
    instruction: "FOCUS: a situation that needs careful formal register and polite indirect requests.",
    score: (i) => ((i.content as { register?: string })?.register === "formal" ? 1 : 0),
    minScore: 1,
  },
};

// Speaking: grammar/vocabulary errors are drilled like the same errors in writing;
// repeating errors with Listen and Repeat.
for (const k of Object.keys(FOCUS_SPECS).filter((x) => x.startsWith("writing_") && x !== "writing_register")) {
  FOCUS_SPECS[k.replace("writing_", "speaking_")] = FOCUS_SPECS[k];
}
FOCUS_SPECS.speaking_repeat = {
  label: "Repeating sentences",
  taskType: "listen_and_repeat",
  instruction: "FOCUS: make the longer sentences rich in linking words and relative clauses, the structures hardest to hold in memory.",
  score: always,
  minScore: 1,
};
FOCUS_SPECS.speaking_register = {
  label: "Register (speaking)",
  taskType: "take_an_interview",
  instruction: "FOCUS: questions that invite a polite, well-hedged opinion.",
  score: always,
  minScore: 1,
};

export const focusSpec = (category: string | null | undefined): FocusSpec | null =>
  (category && FOCUS_SPECS[category]) || null;

/** Task type for a drill: the spec's own, or where most of the errors happened. */
export function focusTaskType(category: string, errorTaskTypes: string[]): TaskType {
  const spec = focusSpec(category);
  if (spec?.taskType) return spec.taskType;
  return (errorTaskTypes[0] ?? "read_academic_passage") as TaskType;
}
