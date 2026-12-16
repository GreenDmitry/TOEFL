/**
 * Salvaging a multi-question item instead of rejecting it whole.
 *
 * A lecture or passage with five questions used to be thrown away when the
 * reviewer found ONE weak question (answerable without the text, or with easy
 * distractors). When the text itself passed every check and the problems are
 * confined to specific questions, those questions are dropped instead — as
 * long as enough remain for the task format. Questions that survive were
 * solved blind, correctly and without any flag, so the bar for what the
 * learner sees does not move.
 */

/** Failed checks that can be about single questions; anything else rejects the item. */
export const QUESTION_LEVEL_CHECKS = new Set(["no_answer_leakage", "distractors_plausible"]);

export interface TrimInput {
  /** the reviewer's checks (true = passed) */
  checks: Record<string, boolean>;
  /** question numbers (1-based) the reviewer flagged */
  flagged: number[];
  /** issues from comparing the blind answers with the key ("Q2: …") */
  blindIssues: string[];
  /** questions in the item */
  count: number;
  /** fewest questions the task format allows */
  min: number;
  /** the first question (main idea) must stay */
  keepFirst: boolean;
}

/** 0-based indexes of the questions to drop, or null when the item cannot be salvaged. */
export function planTrim(t: TrimInput): number[] | null {
  const failed = Object.entries(t.checks)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  if (failed.some((k) => !QUESTION_LEVEL_CHECKS.has(k))) return null;

  const drop = new Set<number>();
  for (const n of t.flagged) if (Number.isInteger(n) && n >= 1 && n <= t.count) drop.add(n - 1);
  for (const issue of t.blindIssues) {
    const m = /^Q(\d+):/.exec(issue);
    if (!m) return null; // a problem that is not about one question
    drop.add(Number(m[1]) - 1);
  }
  if (!drop.size) return null; // rejected, but nothing points at a question
  if (t.keepFirst && drop.has(0)) return null;
  if (t.count - drop.size < t.min) return null;
  return [...drop].sort((a, b) => a - b);
}
