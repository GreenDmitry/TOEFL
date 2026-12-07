/**
 * Section band estimates for mocks and practice (plan §4.2, §4.3).
 *
 * All tables are PROVISIONAL (see config/scoring.ts); every band produced
 * here must be shown as an estimate.
 */
import { SECTIONS, type Section, type TaskType } from "@config/exam";
import {
  mapPctToBand,
  MODULE_2_ROUTING_THRESHOLD,
  OBJECTIVE_BAND_TABLES,
  overallBand,
  roundToHalfBand,
} from "@config/scoring";
import { LEVEL_BASE } from "@/lib/bank/types";

export type ObjectiveSection = "reading" | "listening";
export type ObjectiveRoute = "harder" | "easier" | "unrouted";

/** One scored set (task instance) of an objective section. */
export interface ObjectiveResponse {
  /** Item difficulty on the Elo scale (B2 −200, C1 0, C2 +200). */
  difficulty: number;
  /** Questions answered correctly in the set. */
  correct: number;
  /** Questions in the set. */
  total: number;
  module: 1 | 2;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Weight of a response by item difficulty:
 * `w = clamp(1 + (difficulty − LEVEL_BASE.B2) / 400, 0.5, 2)` → B2 1.0, C1 1.5, C2 2.0.
 */
export function difficultyWeight(difficulty: number): number {
  return clamp(1 + (difficulty - LEVEL_BASE.B2) / 400, 0.5, 2);
}

/**
 * Difficulty-weighted fraction correct: `Σ w·correct / Σ w·total`
 * (`correct` clamped to 0..total). Returns 0 when there are no questions.
 */
export function weightedPct(responses: readonly ObjectiveResponse[]): number {
  let num = 0;
  let den = 0;
  for (const r of responses) {
    if (!(r.total > 0)) continue;
    const w = difficultyWeight(r.difficulty);
    num += w * clamp(r.correct, 0, r.total);
    den += w * r.total;
  }
  return den > 0 ? num / den : 0;
}

/**
 * Reading / Listening band estimate over all modules:
 * `band = mapPctToBand(weightedPct(responses), OBJECTIVE_BAND_TABLES[section][route])`.
 * The route selects the table: only the `harder` route can reach 5.5+.
 * Throws if there are no scored questions.
 */
export function objectiveSectionBand(
  section: ObjectiveSection,
  responses: readonly ObjectiveResponse[],
  route: ObjectiveRoute,
): { band: number; pct: number; estimate: true } {
  if (!responses.some((r) => r.total > 0)) throw new Error(`No scored ${section} responses`);
  const pct = weightedPct(responses);
  return { band: mapPctToBand(pct, OBJECTIVE_BAND_TABLES[section][route]), pct, estimate: true };
}

/** Plain (unweighted) fraction correct of module-1 responses, for routing. */
export function module1Pct(responses: readonly ObjectiveResponse[]): number {
  let c = 0;
  let t = 0;
  for (const r of responses) {
    if (r.module !== 1 || !(r.total > 0)) continue;
    c += clamp(r.correct, 0, r.total);
    t += r.total;
  }
  return t > 0 ? c / t : 0;
}

/** Module-2 route: `harder` when module-1 % correct ≥ MODULE_2_ROUTING_THRESHOLD (0.6), else `easier`. */
export function routeModule2(module1Pct: number): "harder" | "easier" {
  return module1Pct >= MODULE_2_ROUTING_THRESHOLD ? "harder" : "easier";
}

// ------------------------------------------------------------------ writing

/** Documented Writing-section weights (sum = 1). PROVISIONAL. */
export const WRITING_WEIGHTS = {
  build_a_sentence: 0.3,
  write_email: 0.3,
  write_academic_discussion: 0.4,
} as const satisfies Partial<Record<TaskType, number>>;

export type WritingPart =
  /** Build a Sentence: fraction of sentences correct (0..1). */
  | { taskType: "build_a_sentence"; pct: number }
  /** Rubric-scored tasks: band 1–6. */
  | { taskType: "write_email" | "write_academic_discussion"; band: number };

/**
 * Writing section band:
 * - Build a Sentence % → band via `mapPctToBand(pct, OBJECTIVE_BAND_TABLES.reading.unrouted)`
 *   (provisional proxy until a writing-specific table is calibrated);
 * - several entries of one task type are averaged (BaS: mean pct);
 * - `band = roundToHalfBand(Σ w·band / Σ w)` over the parts present
 *   (weights {@link WRITING_WEIGHTS}, renormalised when parts are missing).
 * Throws when no part is present.
 */
export function writingSectionBand(parts: readonly WritingPart[]): {
  band: number;
  components: Partial<Record<keyof typeof WRITING_WEIGHTS, number>>;
  estimate: true;
} {
  const acc: Partial<Record<keyof typeof WRITING_WEIGHTS, { sum: number; n: number }>> = {};
  for (const p of parts) {
    const v = p.taskType === "build_a_sentence" ? p.pct : p.band;
    if (typeof v !== "number" || Number.isNaN(v)) continue;
    const a = (acc[p.taskType] ??= { sum: 0, n: 0 });
    a.sum += v;
    a.n++;
  }
  const components: Partial<Record<keyof typeof WRITING_WEIGHTS, number>> = {};
  let sum = 0;
  let wsum = 0;
  for (const key of Object.keys(WRITING_WEIGHTS) as (keyof typeof WRITING_WEIGHTS)[]) {
    const a = acc[key];
    if (!a) continue;
    const mean = a.sum / a.n;
    const band =
      key === "build_a_sentence" ? mapPctToBand(mean, OBJECTIVE_BAND_TABLES.reading.unrouted) : clamp(mean, 1, 6);
    components[key] = band;
    sum += WRITING_WEIGHTS[key] * band;
    wsum += WRITING_WEIGHTS[key];
  }
  if (wsum === 0) throw new Error("No scored writing parts");
  return { band: roundToHalfBand(sum / wsum), components, estimate: true };
}

// ------------------------------------------------------------------ report

export interface ExamReport {
  sections: Partial<Record<Section, number>>;
  /** Official-style overall (mean of 4, half-band rounding) — only when all four sections are present. */
  overall: number | null;
  /** Half-band-rounded mean of the sections present (null if none). */
  partialMean: number | null;
  /** Sections without a band. */
  missing: Section[];
}

/** Combine section bands into a report; ignores non-numeric / NaN entries. */
export function examReport(sectionBands: Partial<Record<Section, number>>): ExamReport {
  const sections: Partial<Record<Section, number>> = {};
  for (const s of SECTIONS) {
    const v = sectionBands[s];
    if (typeof v === "number" && !Number.isNaN(v)) sections[s] = v;
  }
  const present = Object.values(sections);
  const missing = SECTIONS.filter((s) => sections[s] === undefined);
  return {
    sections,
    overall: missing.length === 0 ? overallBand(sections as Record<Section, number>) : null,
    partialMean: present.length ? roundToHalfBand(present.reduce((a, b) => a + b, 0) / present.length) : null,
    missing,
  };
}
