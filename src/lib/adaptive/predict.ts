import { SECTION_ORDER, TASK_SPECS, type Section, type TaskType } from "@config/exam";
import { overallBand, roundToHalfBand } from "@config/scoring";
import { bandFromAbility, type AbilityState } from "./elo";

/**
 * Predicted band per section (estimates): the latest exam/diagnostic result
 * (if recent) blended with the practice skill estimates, which keep moving.
 */
export interface Prediction {
  band: number;
  source: "exam" | "practice" | "both";
  /** answers behind the practice estimate */
  evidence: number;
  confident: boolean;
}

export const EXAM_RECENT_DAYS = 30;
const MIN_ANSWERS = 3;

export function predictSections(
  skills: Map<TaskType, AbilityState>,
  exams: { finished_at: string; section_bands: Partial<Record<Section, number>> | null }[],
  now: Date,
): Partial<Record<Section, Prediction>> {
  const out: Partial<Record<Section, Prediction>> = {};
  const recent = exams
    .filter((e) => e.section_bands && now.getTime() - new Date(e.finished_at).getTime() <= EXAM_RECENT_DAYS * 86_400_000)
    .sort((a, b) => b.finished_at.localeCompare(a.finished_at));
  for (const section of SECTION_ORDER) {
    let n = 0;
    let sum = 0;
    for (const [t, s] of skills) {
      if (TASK_SPECS[t]?.section !== section || s.n < MIN_ANSWERS) continue;
      sum += s.ability * s.n;
      n += s.n;
    }
    const practice = n ? bandFromAbility(sum / n) : null;
    const exam = recent.find((e) => typeof e.section_bands?.[section] === "number")?.section_bands?.[section] ?? null;
    if (practice === null && exam === null) continue;
    const band = exam !== null && practice !== null ? roundToHalfBand(0.6 * exam + 0.4 * practice) : (exam ?? practice)!;
    out[section] = { band, source: exam !== null && practice !== null ? "both" : exam !== null ? "exam" : "practice", evidence: n, confident: exam !== null || n >= 15 };
  }
  return out;
}

/** Overall: official-style mean of four when all are predicted, else null. */
export function predictOverall(p: Partial<Record<Section, Prediction>>): number | null {
  if (!SECTION_ORDER.every((s) => p[s])) return null;
  return overallBand(Object.fromEntries(SECTION_ORDER.map((s) => [s, p[s]!.band])) as Record<Section, number>);
}
