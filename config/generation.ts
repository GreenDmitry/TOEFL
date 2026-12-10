import type { TaskType } from "@config/exam";

/**
 * Reasoning effort per pipeline step (reasoning tokens are billed as output
 * and are most of each call's latency). Measured Dec 2026, see docs/generation-cost.md:
 * the reviewer at "medium" agreed with "high" within run-to-run noise at
 * ~58 % of the cost and ~2× the speed; "low" became lenient on objective items.
 */
export type Effort = "low" | "medium" | "high";

/** Tasks without an answer key: the reviewer only checks the prompt's quality. */
export const OPEN_TASKS: readonly TaskType[] = ["write_email", "write_academic_discussion", "listen_and_repeat", "take_an_interview"];

const envEffort = (v: string | undefined): Effort | undefined => (v === "low" || v === "medium" || v === "high" ? v : undefined);

export function generateEffort(taskType: TaskType): Effort {
  return envEffort(process.env.GEN_EFFORT) ?? (OPEN_TASKS.includes(taskType) ? "low" : "medium");
}

export function validateEffort(taskType: TaskType): Effort {
  return envEffort(process.env.VALIDATE_EFFORT) ?? (OPEN_TASKS.includes(taskType) ? "low" : "medium");
}

/** Parallel TTS requests per item (segments are independent). */
export const TTS_CONCURRENCY = 4;
