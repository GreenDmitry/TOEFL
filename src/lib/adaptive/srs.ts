/**
 * SM-2 spaced repetition for the vocabulary deck (plan §4.4).
 *
 * Mirrors the `vocab` table columns: `srs_due` (date), `srs_interval` (int
 * days), `srs_ease` (numeric, default 2.5), `reps` (int).
 *
 * Dates are calendar days in the caller's LOCAL time zone, formatted
 * `YYYY-MM-DD`, so they compare correctly as strings.
 */

/** Scheduling state of one card. */
export interface SrsCard {
  /** Current interval in days (0 for a never-reviewed card). */
  interval: number;
  /** Ease factor (SM-2 "EF"); new cards start at {@link DEFAULT_EASE}. */
  ease: number;
  /** Consecutive successful reviews (resets on a lapse). */
  reps: number;
}

export interface SrsReviewResult extends SrsCard {
  /** Next due date, `YYYY-MM-DD`. */
  due: string;
}

export const DEFAULT_EASE = 2.5;
export const MIN_EASE = 1.3;

/** A brand-new card (due immediately). */
export const NEW_CARD: Readonly<SrsCard> = Object.freeze({ interval: 0, ease: DEFAULT_EASE, reps: 0 });

/** The four review buttons in the UI and the SM-2 quality (0..5) each maps to. */
export const GRADE_QUALITY = { again: 1, hard: 3, good: 4, easy: 5 } as const;
export type SrsGrade = keyof typeof GRADE_QUALITY;

/** Format a Date as local `YYYY-MM-DD`. */
export function toDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Local calendar date `days` after `d` (DST-safe: uses calendar arithmetic). */
export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/**
 * SM-2 ease update:
 * `ease' = max(1.3, ease + (0.1 − (5 − q) · (0.08 + (5 − q) · 0.02)))`
 * → q=5: +0.10, q=4: ±0, q=3: −0.14, q=2: −0.32, q=1: −0.54, q=0: −0.80.
 */
export function nextEase(ease: number, quality: number): number {
  const d = 5 - quality;
  const e = ease + (0.1 - d * (0.08 + d * 0.02));
  // round away float noise (2.5 − 0.14 = 2.3600000000000003)
  return Math.max(MIN_EASE, Math.round(e * 1e6) / 1e6);
}

/**
 * Apply one review (classic SM-2, as in Wozniak 1990 / Wikipedia):
 * - q < 3 (lapse): `reps = 0`, `interval = 1`.
 * - q ≥ 3: interval = 1 if reps was 0, 6 if reps was 1, else `round(interval · ease)`
 *   using the ease BEFORE this review; then `reps += 1`.
 * - The ease is updated on every review with {@link nextEase} (floor 1.3).
 * `quality` is rounded and clamped to 0..5. `due = today + interval`.
 */
export function review(card: SrsCard, quality: number, today: Date): SrsReviewResult {
  const q = Math.min(5, Math.max(0, Math.round(Number.isFinite(quality) ? quality : 0)));
  let interval: number;
  let reps: number;
  if (q < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (card.reps <= 0) interval = 1;
    else if (card.reps === 1) interval = 6;
    else interval = Math.max(1, Math.round(Math.max(1, card.interval) * card.ease));
    reps = card.reps + 1;
  }
  const ease = nextEase(card.ease, q);
  return { interval, ease, reps, due: toDateString(addDays(today, interval)) };
}

/** Convenience: review with one of the four UI buttons. */
export const reviewWithGrade = (card: SrsCard, grade: SrsGrade, today: Date): SrsReviewResult =>
  review(card, GRADE_QUALITY[grade], today);

/** A card is due when it has no due date yet or its due date is today or earlier. */
export function isDue(card: { due: string | null | undefined }, today: Date): boolean {
  if (!card.due) return true;
  return card.due.slice(0, 10) <= toDateString(today);
}
