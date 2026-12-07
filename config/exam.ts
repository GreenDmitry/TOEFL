/**
 * TOEFL iBT — NEW FORMAT (in effect since 21 Jan 2026). Plan §2.
 *
 * Single source of truth for sections, task types, counts and timing.
 * The real test is multistage-adaptive, so counts/timings vary slightly;
 * everything here is configurable. Never model the OLD format
 * (long passages, 4 speaking tasks, integrated essay, 0–30 scores).
 */

export const SECTIONS = ["reading", "listening", "writing", "speaking"] as const;
export type Section = (typeof SECTIONS)[number];

/** Mock-test order (plan §2): Reading → Listening → Writing → Speaking. */
export const SECTION_ORDER: readonly Section[] = SECTIONS;

export const TASK_TYPES = [
  // Reading
  "complete_the_words",
  "read_daily_life",
  "read_academic_passage",
  // Listening
  "listen_choose_response",
  "listen_conversation",
  "listen_announcement",
  "listen_academic_talk",
  // Writing
  "build_a_sentence",
  "write_email",
  "write_academic_discussion",
  // Speaking
  "listen_and_repeat",
  "take_an_interview",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const CEFR_LEVELS = ["B2", "C1", "C2"] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export type ScoringKind =
  | "objective" // deterministic check in code
  | "llm_rubric" // writing rubric, double-run
  | "azure_scripted" // pronunciation vs reference text
  | "azure_unscripted_plus_llm"; // pronunciation + content

export interface TaskTypeSpec {
  id: TaskType;
  section: Section;
  label: string;
  /** One-line description shown in the UI. */
  summary: string;
  scoring: ScoringKind;
  /** Needs TTS audio. */
  audio: boolean;
  /** Needs microphone recording. */
  recording: boolean;
  /** Scored questions produced by ONE instance of this task (a "set"). */
  questionsPerSet: { min: number; max: number };
  /** Per-instance time limit in seconds, when the task is individually timed. */
  timeLimitSec?: number;
  /** Generator constraints the prompts and Zod schemas must enforce. */
  constraints: Record<string, number | string | boolean | readonly string[]>;
}

export const TASK_SPECS: Record<TaskType, TaskTypeSpec> = {
  // ------------------------------------------------------------------ Reading
  complete_the_words: {
    id: "complete_the_words",
    section: "reading",
    label: "Complete the Words",
    summary: "Fill in the missing letters of 10 truncated words in a short academic paragraph.",
    scoring: "objective",
    audio: false,
    recording: false,
    questionsPerSet: { min: 10, max: 10 },
    constraints: {
      paragraphWords: "70-90",
      truncatedWords: 10,
      visiblePrefixLetters: "2-3",
      firstSentenceIntact: true,
      caseInsensitive: true,
      targets: ["morphology", "collocations", "function words"],
    },
  },
  read_daily_life: {
    id: "read_daily_life",
    section: "reading",
    label: "Read in Daily Life",
    summary: "Short real-world texts (email, notice, schedule, menu, post, form) with 2–3 questions each.",
    scoring: "objective",
    audio: false,
    recording: false,
    questionsPerSet: { min: 2, max: 3 },
    constraints: {
      genres: ["email", "notice", "schedule", "menu", "social_post", "form"],
      textWords: "40-150",
      options: 4,
    },
  },
  read_academic_passage: {
    id: "read_academic_passage",
    section: "reading",
    label: "Read an Academic Passage",
    summary: "A short university-style text (~150–250 words) with multiple-choice questions.",
    scoring: "objective",
    audio: false,
    recording: false,
    questionsPerSet: { min: 4, max: 6 },
    constraints: {
      passageWords: "150-250",
      options: 4,
      questionTypes: ["main_idea", "detail", "inference", "vocabulary_in_context", "author_purpose"],
    },
  },

  // ---------------------------------------------------------------- Listening
  listen_choose_response: {
    id: "listen_choose_response",
    section: "listening",
    label: "Listen and Choose a Response",
    summary: "Hear one line, then pick the most appropriate written reply.",
    scoring: "objective",
    audio: true,
    recording: false,
    questionsPerSet: { min: 1, max: 1 },
    constraints: { voices: 1, options: 4, targets: ["pragmatics", "idioms", "indirect answers"] },
  },
  listen_conversation: {
    id: "listen_conversation",
    section: "listening",
    label: "Listen to a Conversation",
    summary: "A campus or daily-life dialogue between two speakers, followed by questions.",
    scoring: "objective",
    audio: true,
    recording: false,
    questionsPerSet: { min: 2, max: 3 },
    constraints: { voices: 2, distinctVoices: true, options: 4, audioSeconds: "45-90" },
  },
  listen_announcement: {
    id: "listen_announcement",
    section: "listening",
    label: "Listen to an Announcement",
    summary: "A campus or academic announcement by one speaker, followed by questions.",
    scoring: "objective",
    audio: true,
    recording: false,
    questionsPerSet: { min: 2, max: 3 },
    constraints: { voices: 1, options: 4, audioSeconds: "30-60" },
  },
  listen_academic_talk: {
    id: "listen_academic_talk",
    section: "listening",
    label: "Listen to an Academic Talk",
    summary: "A short lecture (shorter than the old format), followed by questions.",
    scoring: "objective",
    audio: true,
    recording: false,
    questionsPerSet: { min: 3, max: 5 },
    constraints: { voices: 1, options: 4, audioSeconds: "90-150" },
  },

  // ------------------------------------------------------------------ Writing
  build_a_sentence: {
    id: "build_a_sentence",
    section: "writing",
    label: "Build a Sentence",
    summary: "Arrange scrambled words/chunks into a correct reply in a short dialogue.",
    scoring: "objective",
    audio: false,
    recording: false,
    questionsPerSet: { min: 1, max: 1 },
    constraints: { chunks: "5-9", distractors: "0-1", exactSequence: true },
  },
  write_email: {
    id: "write_email",
    section: "writing",
    label: "Write an Email",
    summary: "Respond to a scenario covering 2–3 required points, in the right register.",
    scoring: "llm_rubric",
    audio: false,
    recording: false,
    questionsPerSet: { min: 1, max: 1 },
    timeLimitSec: 7 * 60,
    constraints: { bulletPoints: "2-3", recommendedWords: "80-150" },
  },
  write_academic_discussion: {
    id: "write_academic_discussion",
    section: "writing",
    label: "Write for an Academic Discussion",
    summary: "Contribute an original post to a professor's question after two student posts.",
    scoring: "llm_rubric",
    audio: false,
    recording: false,
    questionsPerSet: { min: 1, max: 1 },
    timeLimitSec: 10 * 60,
    constraints: { studentPosts: 2, recommendedMinWords: 100 },
  },

  // ----------------------------------------------------------------- Speaking
  listen_and_repeat: {
    id: "listen_and_repeat",
    section: "speaking",
    label: "Listen and Repeat",
    summary: "Hear a sentence once and repeat it exactly. 7 sentences, increasing length.",
    scoring: "azure_scripted",
    audio: true,
    recording: true,
    questionsPerSet: { min: 7, max: 7 },
    constraints: { sentences: 7, increasingLength: true, singleScenario: true, playOnce: true },
  },
  take_an_interview: {
    id: "take_an_interview",
    section: "speaking",
    label: "Take an Interview",
    summary: "Answer 4 interviewer questions on one topic, personal → abstract. ~45 s each, no prep.",
    scoring: "azure_unscripted_plus_llm",
    audio: true,
    recording: true,
    questionsPerSet: { min: 4, max: 4 },
    timeLimitSec: 45,
    constraints: { questions: 4, answerSeconds: 45, prepSeconds: 0, progression: "personal_to_abstract" },
  },
};

/** One block of a module: N instances (sets) of a task type. */
export interface ModuleBlock {
  taskType: TaskType;
  sets: number;
}

export interface SectionSpec {
  id: Section;
  label: string;
  /** Approximate scored items on the real test (for display / sanity checks). */
  approxItems: number;
  timeLimitSec: number;
  adaptive: boolean;
  /**
   * Module layout. Adaptive sections have 2 modules; module 2 is served
   * in a harder or easier variant depending on module-1 performance.
   */
  modules: ModuleBlock[][];
}

export const SECTION_SPECS: Record<Section, SectionSpec> = {
  reading: {
    id: "reading",
    label: "Reading",
    approxItems: 50,
    timeLimitSec: 30 * 60,
    adaptive: true,
    // per module ≈ 10 + 3×~2.5 + ~5 ≈ 23–25 → two modules ≈ 48–50
    modules: [
      [
        { taskType: "complete_the_words", sets: 1 },
        { taskType: "read_daily_life", sets: 3 },
        { taskType: "read_academic_passage", sets: 1 },
      ],
      [
        { taskType: "complete_the_words", sets: 1 },
        { taskType: "read_daily_life", sets: 3 },
        { taskType: "read_academic_passage", sets: 1 },
      ],
    ],
  },
  listening: {
    id: "listening",
    label: "Listening",
    approxItems: 47,
    timeLimitSec: 29 * 60,
    adaptive: true,
    // per module ≈ 8 + 2×2.5 + 1×2.5 + 2×4 ≈ 23 → two modules ≈ 46–48
    modules: [
      [
        { taskType: "listen_choose_response", sets: 8 },
        { taskType: "listen_conversation", sets: 2 },
        { taskType: "listen_announcement", sets: 1 },
        { taskType: "listen_academic_talk", sets: 2 },
      ],
      [
        { taskType: "listen_choose_response", sets: 8 },
        { taskType: "listen_conversation", sets: 2 },
        { taskType: "listen_announcement", sets: 1 },
        { taskType: "listen_academic_talk", sets: 2 },
      ],
    ],
  },
  writing: {
    id: "writing",
    label: "Writing",
    approxItems: 12,
    timeLimitSec: 23 * 60,
    adaptive: false,
    modules: [
      [
        { taskType: "build_a_sentence", sets: 10 },
        { taskType: "write_email", sets: 1 },
        { taskType: "write_academic_discussion", sets: 1 },
      ],
    ],
  },
  speaking: {
    id: "speaking",
    label: "Speaking",
    approxItems: 11,
    timeLimitSec: 8 * 60,
    adaptive: false,
    modules: [
      [
        { taskType: "listen_and_repeat", sets: 1 }, // 1 set = 7 sentences
        { taskType: "take_an_interview", sets: 1 }, // 1 set = 4 questions
      ],
    ],
  },
};

export const MODULE_2_ROUTES = ["harder", "easier"] as const;
export type Module2Route = (typeof MODULE_2_ROUTES)[number];

/** Diagnostic (plan §5.2): a shortened run of all 4 sections, ~35 min. */
export const DIAGNOSTIC_TARGET_MINUTES = 35;

export const taskTypesForSection = (section: Section): TaskType[] =>
  TASK_TYPES.filter((t) => TASK_SPECS[t].section === section);

/** Expected scored-question range for a module layout. */
export function questionRange(blocks: ModuleBlock[]): { min: number; max: number } {
  return blocks.reduce(
    (acc, b) => ({
      min: acc.min + b.sets * TASK_SPECS[b.taskType].questionsPerSet.min,
      max: acc.max + b.sets * TASK_SPECS[b.taskType].questionsPerSet.max,
    }),
    { min: 0, max: 0 },
  );
}

export const totalTimeSec = (sections: readonly Section[] = SECTION_ORDER) =>
  sections.reduce((s, id) => s + SECTION_SPECS[id].timeLimitSec, 0);

/** Minimum validated stock per task type × CEFR level (plan §4.1). */
export const BANK_TARGET_PER_LEVEL = 20;
