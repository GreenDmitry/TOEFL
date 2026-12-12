/**
 * Elo-style ability estimation per task type (plan §4.3).
 *
 * Learner ability and item difficulty share one internal scale
 * (`ELO.scale` = 400 points per factor-of-10 in odds). Level baselines come
 * from `LEVEL_BASE`: B2 = −200, C1 = 0, C2 = +200.
 *
 * Pure functions only — persistence lives elsewhere.
 */
import { CEFR_LEVELS, type CefrLevel } from "@config/exam";
import { ELO, roundToHalfBand } from "@config/scoring";
import { LEVEL_BASE } from "@/lib/bank/types";

/** Ability estimate for one (user, task type) pair. */
export interface AbilityState {
  /** Point estimate on the internal Elo scale. */
  ability: number;
  /** Rough 1-sigma uncertainty in Elo points; shrinks as evidence accumulates. */
  uncertainty: number;
  /** Number of scored responses (sets) folded into the estimate. */
  n: number;
}

/** Uncertainty of a brand-new estimate. */
export const UNCERTAINTY_INITIAL = 350;
/** Uncertainty never drops below this (learners keep changing). */
export const UNCERTAINTY_FLOOR = 60;
/** Ability / difficulty are clamped to ±ABILITY_LIMIT to keep the scale sane. */
export const ABILITY_LIMIT = 800;
/** Default K for item-difficulty drift (items move much slower than learners). */
export const K_ITEM_DEFAULT = 8;

/** Starting state: C1 baseline (0), maximal uncertainty, no evidence. */
export const INITIAL_ABILITY: Readonly<AbilityState> = Object.freeze({
  ability: 0,
  uncertainty: UNCERTAINTY_INITIAL,
  n: 0,
});

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const clampRating = (x: number) => clamp(x, -ABILITY_LIMIT, ABILITY_LIMIT);
const clamp01 = (x: number) => (Number.isFinite(x) ? clamp(x, 0, 1) : 0);

/**
 * Expected score (probability of success) of a learner on an item:
 * `E = 1 / (1 + 10^((difficulty − ability) / scale))`.
 * E = 0.5 when ability equals difficulty; +400 ability ⇒ odds ×10.
 */
export function expectedScore(ability: number, difficulty: number, scale: number = ELO.scale): number {
  return 1 / (1 + Math.pow(10, (difficulty - ability) / scale));
}

/**
 * K-factor after `n` prior responses:
 * `K(n) = max(kMin, kInitial / sqrt(1 + n/4))` → 48 at n=0, 24 at n=12, 12 (floor) from n=60.
 */
export function kFactor(n: number): number {
  return Math.max(ELO.kMin, ELO.kInitial / Math.sqrt(1 + Math.max(0, n) / 4));
}

/**
 * Uncertainty after `n` responses:
 * `σ(n) = max(60, 350 / sqrt(1 + n/4))` → 350, 175 at n=12, 87.5 at n=60, floor 60 from n≈132.
 */
export function uncertaintyFor(n: number): number {
  return Math.max(UNCERTAINTY_FLOOR, UNCERTAINTY_INITIAL / Math.sqrt(1 + Math.max(0, n) / 4));
}

/**
 * Fold one scored response into the ability estimate:
 * `ability' = clamp(ability + K(n) · (score − E(ability, difficulty)), ±800)`,
 * where `score` is the fraction correct of the set (0..1, clamped; NaN ⇒ 0).
 * `n' = n + 1` and `uncertainty' = min(uncertainty, σ(n'))`.
 */
export function updateAbility(state: AbilityState, difficulty: number, score: number): AbilityState {
  const s = clamp01(score);
  const e = expectedScore(state.ability, difficulty);
  const n = state.n + 1;
  return {
    ability: clampRating(state.ability + kFactor(state.n) * (s - e)),
    uncertainty: Math.min(state.uncertainty, uncertaintyFor(n)),
    n,
  };
}

/**
 * Item-side update (items drift slowly):
 * `difficulty' = clamp(difficulty − kItem · (score − E(ability, difficulty)), ±800)`.
 * A learner doing better than expected makes the item look easier.
 */
export function updateDifficulty(
  difficulty: number,
  ability: number,
  score: number,
  kItem: number = K_ITEM_DEFAULT,
): number {
  const e = expectedScore(ability, difficulty);
  return clampRating(difficulty - kItem * (clamp01(score) - e));
}

/**
 * Item difficulty that gives the learner the target success probability
 * (drill mode, ~70 %). Inverts the logistic:
 * `d = ability + scale · log10(1/target − 1)` → for 0.7: `ability − 147`.
 * `targetSuccess` is clamped to [0.01, 0.99].
 */
export function pickTargetDifficulty(
  ability: number,
  targetSuccess: number = ELO.drillTargetSuccess,
  scale: number = ELO.scale,
): number {
  const t = clamp(targetSuccess, 0.01, 0.99);
  return ability + scale * Math.log10(1 / t - 1);
}

/**
 * Nearest CEFR level by `LEVEL_BASE` (B2 −200, C1 0, C2 +200).
 * Exact midpoints (±100) resolve to the LOWER level (conservative).
 */
export function levelForAbility(ability: number): CefrLevel {
  let best: CefrLevel = CEFR_LEVELS[0];
  let bestDist = Infinity;
  for (const level of CEFR_LEVELS) {
    const d = Math.abs(ability - LEVEL_BASE[level]);
    if (d < bestDist) {
      best = level;
      bestDist = d;
    }
  }
  return best;
}

/** Bank level an item difficulty belongs to (same nearest-baseline rule). */
export const difficultyToLevel = (difficulty: number): CefrLevel => levelForAbility(difficulty);

/**
 * PROVISIONAL ability → band (1–6) map, uncalibrated:
 * `band = roundToHalfBand(clamp(5 + ability / 200, 1, 6))`,
 * i.e. 0 (C1) ≈ 5.0, +200 (C2) ≈ 6.0, −200 (B2) ≈ 4.0, ≤ −800 ⇒ 1.0.
 * The UI must label this as an estimate.
 */
export function bandFromAbility(ability: number): number {
  return roundToHalfBand(clamp(5 + ability / 200, 1, 6));
}
