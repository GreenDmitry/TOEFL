import type { z } from "zod";
import type { CefrLevel, Section, TaskType } from "@config/exam";

export const CEFR_ESTIMATES = ["B1", "B2", "C1", "C2"] as const;
export type CefrEstimate = (typeof CEFR_ESTIMATES)[number];

/** Internal difficulty scale (Elo-like): level baseline + validator adjustment. */
export const LEVEL_BASE: Record<CefrLevel, number> = { B2: -200, C1: 0, C2: 200 };

export interface BuiltItem {
  content: unknown;
  answer_key: unknown;
  explanation: unknown;
  /** Text used for embeddings / duplicate detection. */
  dedupText: string;
}

export interface BlindComparison {
  /** True when the validator's blind answers agree with the key. */
  match: boolean;
  issues: string[];
  /** Task-specific extras to merge into the answer key (e.g. accepted alternative orders). */
  answerKeyPatch?: Record<string, unknown>;
  /** Task-specific explanation built from the reviewer's notes (replaces the generated one). */
  explanationPatch?: unknown;
}

/**
 * Everything the pipeline needs to know about one task type.
 * G = generator output, B = validator's blind-solve output.
 */
export interface TaskDefinition<G = unknown, B = unknown> {
  taskType: TaskType;
  section: Section;
  /** Shape the generator must return (Structured Outputs). */
  genSchema: z.ZodType<G>;
  /** Shape of the validator's blind answers. */
  blindSchema: z.ZodType<B>;
  /** Whether the validator must blind-solve (objective tasks) or only review (writing prompts). */
  objective: boolean;
  /** Deterministic format checks against the 2026 spec; returns human-readable issues. */
  formatCheck(g: G): string[];
  /** Converts generator output into stored content / answer key / explanation. */
  build(g: G, seed: number): BuiltItem;
  /** What the validator sees: the task exactly as the test taker would, without the key. */
  blindView(built: BuiltItem): unknown;
  /** Compares blind answers with the key. */
  compareBlind(built: BuiltItem, blind: B): BlindComparison;
  /** Listening/Speaking: what to record with TTS after validation. */
  audio?: (built: BuiltItem) => AudioPlan;
  /**
   * Multi-question items: weak questions may be dropped instead of rejecting the
   * whole item (see lib/bank/trim.ts). `min` = fewest questions the format allows.
   */
  trim?: { min: number; keepFirst: boolean };
}

export interface AudioPlan {
  /** one entry per speaker; role drives voice casting and speaking style */
  speakers: { role: string; kind: "student" | "staff" | "professor" | "announcer" | "interviewer" | "narrator" }[];
  /** recorded in order; each becomes one clip */
  segments: { speaker: number; text: string; pauseAfterSec: number }[];
}
