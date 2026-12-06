/**
 * Scoring configuration (plan §4.2, §7).
 *
 * All mapping tables are PROVISIONAL until calibrated against the official
 * ETS free practice test(s) (Settings → Calibration, Phase 6). The UI must
 * label every Reading/Listening band as an estimate.
 */
import type { Section } from "./exam";

export const BAND_MIN = 1;
export const BAND_MAX = 6;
export const BAND_STEP = 0.5;
export const DEFAULT_TARGET_BAND = 5.5;

/** Small epsilon so float noise (e.g. 5.2499999) doesn't flip a rounding. */
const EPS = 1e-9;

export const clampBand = (b: number) => Math.min(BAND_MAX, Math.max(BAND_MIN, b));

/** Round to the nearest half band, halves rounding UP (5.25 → 5.5, 5.75 → 6.0). */
export function roundToHalfBand(value: number): number {
  return clampBand(Math.floor(value / BAND_STEP + 0.5 + EPS) * BAND_STEP);
}

/**
 * Overall score = average of the 4 section scores, rounded to the nearest
 * half band (plan §0). Throws unless all four sections are present.
 */
export function overallBand(sectionBands: Record<Section, number>): number {
  const values = (["reading", "listening", "writing", "speaking"] as const).map((s) => {
    const v = sectionBands[s];
    if (typeof v !== "number" || Number.isNaN(v)) throw new Error(`Missing band for ${s}`);
    return v;
  });
  return roundToHalfBand(values.reduce((a, b) => a + b, 0) / values.length);
}

/** Gap of each section to the target (positive = below target). */
export function bandGaps(sectionBands: Partial<Record<Section, number>>, target = DEFAULT_TARGET_BAND) {
  return Object.fromEntries(
    Object.entries(sectionBands).map(([s, b]) => [s, Math.max(0, +(target - (b ?? 0)).toFixed(2))]),
  ) as Partial<Record<Section, number>>;
}

// ---------------------------------------------------------------- R / L
/**
 * Piecewise-linear map from a difficulty-weighted % correct (0–1) to a band.
 * Separate tables per module-2 route: the HARDER route is required to reach
 * 5.5+, so the easier route is capped (plan §4.3).
 * Points must be sorted by `pct` ascending.
 */
export interface MapPoint {
  pct: number;
  band: number;
}

export const OBJECTIVE_BAND_TABLES: Record<"reading" | "listening", Record<"harder" | "easier" | "unrouted", MapPoint[]>> = {
  reading: {
    harder: [
      { pct: 0.0, band: 2.5 },
      { pct: 0.4, band: 3.5 },
      { pct: 0.6, band: 4.5 },
      { pct: 0.75, band: 5.0 },
      { pct: 0.85, band: 5.5 },
      { pct: 0.95, band: 6.0 },
    ],
    easier: [
      { pct: 0.0, band: 1.0 },
      { pct: 0.4, band: 2.0 },
      { pct: 0.6, band: 3.0 },
      { pct: 0.8, band: 4.0 },
      { pct: 1.0, band: 4.5 },
    ],
    // practice sets / drills without routing
    unrouted: [
      { pct: 0.0, band: 1.0 },
      { pct: 0.4, band: 2.5 },
      { pct: 0.6, band: 3.5 },
      { pct: 0.75, band: 4.5 },
      { pct: 0.85, band: 5.0 },
      { pct: 0.93, band: 5.5 },
      { pct: 0.98, band: 6.0 },
    ],
  },
  listening: {
    harder: [
      { pct: 0.0, band: 2.5 },
      { pct: 0.4, band: 3.5 },
      { pct: 0.6, band: 4.5 },
      { pct: 0.75, band: 5.0 },
      { pct: 0.85, band: 5.5 },
      { pct: 0.95, band: 6.0 },
    ],
    easier: [
      { pct: 0.0, band: 1.0 },
      { pct: 0.4, band: 2.0 },
      { pct: 0.6, band: 3.0 },
      { pct: 0.8, band: 4.0 },
      { pct: 1.0, band: 4.5 },
    ],
    unrouted: [
      { pct: 0.0, band: 1.0 },
      { pct: 0.4, band: 2.5 },
      { pct: 0.6, band: 3.5 },
      { pct: 0.75, band: 4.5 },
      { pct: 0.85, band: 5.0 },
      { pct: 0.93, band: 5.5 },
      { pct: 0.98, band: 6.0 },
    ],
  },
};

/** Module-1 % correct at or above which module 2 routes to the harder set. */
export const MODULE_2_ROUTING_THRESHOLD = 0.6;

/** Linear interpolation over a sorted table, result rounded to a half band. */
export function mapPctToBand(pct: number, table: MapPoint[]): number {
  if (table.length === 0) throw new Error("Empty band table");
  const p = Math.min(1, Math.max(0, pct));
  if (p <= table[0].pct) return roundToHalfBand(table[0].band);
  for (let i = 1; i < table.length; i++) {
    const a = table[i - 1];
    const b = table[i];
    if (p <= b.pct) {
      const t = (p - a.pct) / (b.pct - a.pct);
      return roundToHalfBand(a.band + t * (b.band - a.band));
    }
  }
  return roundToHalfBand(table[table.length - 1].band);
}

// ---------------------------------------------------------------- Writing
export const WRITING_SCORING = {
  /** Two independent rubric runs; if they differ by more than this, run a 3rd and take the median. */
  maxRunDisagreement: 0.5,
  runs: 2,
  subScores: [
    "task_fulfilment",
    "development",
    "organization",
    "grammar",
    "vocabulary",
    "register",
  ] as const,
};

/** Aggregate rubric runs: mean of 2 if they agree within tolerance, else median of all (≥3). */
export function aggregateRubricRuns(bands: number[]): { band: number; needsThirdRun: boolean } {
  if (bands.length === 0) throw new Error("No runs");
  if (bands.length === 1) return { band: roundToHalfBand(bands[0]), needsThirdRun: false };
  if (bands.length === 2) {
    const disagree = Math.abs(bands[0] - bands[1]) > WRITING_SCORING.maxRunDisagreement;
    return { band: roundToHalfBand((bands[0] + bands[1]) / 2), needsThirdRun: disagree };
  }
  const sorted = [...bands].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { band: roundToHalfBand(median), needsThirdRun: false };
}

// ---------------------------------------------------------------- Speaking
/**
 * Listen and Repeat: Azure scripted metrics (0–100) → band.
 * Composite = weighted mean of the metrics; then mapped through the table.
 */
export const LISTEN_REPEAT = {
  weights: { accuracy: 0.35, completeness: 0.3, fluency: 0.2, prosody: 0.15 },
  table: [
    { pct: 0.0, band: 1.0 },
    { pct: 0.5, band: 2.5 },
    { pct: 0.65, band: 3.5 },
    { pct: 0.75, band: 4.5 },
    { pct: 0.85, band: 5.0 },
    { pct: 0.9, band: 5.5 },
    { pct: 0.96, band: 6.0 },
  ] as MapPoint[],
};

/** Take an Interview: documented component weights (sum = 1). */
export const INTERVIEW = {
  weights: {
    pronunciation: 0.15, // Azure unscripted
    fluency: 0.2, // Azure fluency + STT pause/speech-rate metrics
    prosody: 0.1, // Azure prosody (+ optional audio-eval pass)
    content: 0.55, // LLM: relevance, elaboration, coherence, grammar, vocabulary
  },
  /** STT-derived fluency targets used to normalise timing metrics. */
  fluencyTargets: { minWpm: 110, maxWpm: 170, maxLongPauses: 2, longPauseSec: 1.5 },
};

/** Weighted mean of components already on the 1–6 band scale. */
export function weightedBand(components: Record<string, number>, weights: Record<string, number>): number {
  let sum = 0;
  let wsum = 0;
  for (const [k, w] of Object.entries(weights)) {
    const v = components[k];
    if (typeof v === "number" && !Number.isNaN(v)) {
      sum += v * w;
      wsum += w;
    }
  }
  if (wsum === 0) throw new Error("No scored components");
  return roundToHalfBand(sum / wsum);
}

// ---------------------------------------------------------------- Elo (plan §4.3)
export const ELO = {
  /** Ability & item difficulty share one internal scale; 0 ≈ B2/C1 boundary. */
  scale: 400,
  kInitial: 48,
  kMin: 12,
  /** Drill mode targets ~70 % success. */
  drillTargetSuccess: 0.7,
};
