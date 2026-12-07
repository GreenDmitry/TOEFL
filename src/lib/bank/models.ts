import type { CefrLevel, TaskType } from "@config/exam";

/**
 * Which model writes an item (measured on test batches, Dec 2026):
 * - C2 items: the strongest generator (writes genuinely C2 texts);
 * - multiple-choice reading: a reasoning model (the cheap generator's
 *   distractors were too easy to eliminate: 0/4 accepted vs 4/4);
 * - everything else: the cheap generator.
 */
export const MCQ_TASKS: readonly TaskType[] = [
  "read_daily_life",
  "read_academic_passage",
  "listen_choose_response",
  "listen_conversation",
  "listen_announcement",
  "listen_academic_talk",
];

export interface GeneratorModels {
  generate: string;
  strong?: string; // OPENAI_MODEL_GENERATE_STRONG
  c2?: string; // OPENAI_MODEL_GENERATE_C2
}

export function pickGenerator(taskType: TaskType, level: CefrLevel, m: GeneratorModels): string {
  if (level === "C2" && m.c2) return m.c2;
  if (MCQ_TASKS.includes(taskType) && m.strong) return m.strong;
  return m.generate;
}
