import { describe, expect, it } from "vitest";
import {
  addDays,
  GRADE_QUALITY,
  isDue,
  MIN_EASE,
  NEW_CARD,
  nextEase,
  review,
  reviewWithGrade,
  toDateString,
  type SrsCard,
} from "./srs";

const today = new Date(2026, 11, 7); // 2026-12-07 local

describe("nextEase", () => {
  it.each([
    [5, 2.6],
    [4, 2.5],
    [3, 2.36],
    [2, 2.18],
    [1, 1.96],
    [0, 1.7],
  ])("q=%d from 2.5 → %d", (q, e) => expect(nextEase(2.5, q)).toBeCloseTo(e, 10));
  it("never drops below 1.3", () => {
    expect(nextEase(1.3, 0)).toBe(MIN_EASE);
    expect(nextEase(1.4, 1)).toBe(MIN_EASE);
  });
});

describe("review", () => {
  it("follows the textbook sequence 1, 6, 15, 38 with 'good'", () => {
    let c: SrsCard = { ...NEW_CARD };
    const intervals: number[] = [];
    for (let i = 0; i < 4; i++) {
      c = review(c, 4, today);
      intervals.push(c.interval);
    }
    expect(intervals).toEqual([1, 6, 15, 38]); // 6·2.5 = 15, 15·2.5 = 37.5 → 38
    expect(c.ease).toBe(2.5);
    expect(c.reps).toBe(4);
  });
  it("uses the pre-review ease for the interval with 'easy'", () => {
    let c: SrsCard = { ...NEW_CARD };
    c = review(c, 5, today); // 1, ease 2.6
    c = review(c, 5, today); // 6, ease 2.7
    c = review(c, 5, today); // round(6·2.7)=16, ease 2.8
    expect(c.interval).toBe(16);
    expect(c.ease).toBeCloseTo(2.8, 10);
  });
  it("resets on a lapse but keeps the (reduced) ease", () => {
    const c = review({ interval: 38, ease: 2.5, reps: 4 }, 1, today);
    expect(c).toMatchObject({ interval: 1, reps: 0 });
    expect(c.ease).toBeCloseTo(1.96, 10);
    expect(c.due).toBe("2026-12-08");
    // after the lapse the ladder restarts: 1 then 6
    const c2 = review(c, 4, today);
    expect(c2.interval).toBe(1);
    expect(review(c2, 4, today).interval).toBe(6);
  });
  it("'hard' (q=3) passes but lowers ease", () => {
    const c = review({ interval: 6, ease: 2.5, reps: 2 }, 3, today);
    expect(c.interval).toBe(15);
    expect(c.ease).toBeCloseTo(2.36, 10);
  });
  it("hits the ease floor after repeated lapses", () => {
    let c: SrsCard = { ...NEW_CARD };
    for (let i = 0; i < 10; i++) c = review(c, 0, today);
    expect(c.ease).toBe(MIN_EASE);
    expect(c.interval).toBe(1);
  });
  it("computes the due date across month / year ends", () => {
    expect(review({ interval: 6, ease: 2.5, reps: 2 }, 4, new Date(2026, 11, 25)).due).toBe("2027-01-09");
  });
  it("clamps/rounds quality", () => {
    expect(review(NEW_CARD, 9, today).ease).toBeCloseTo(2.6, 10);
    expect(review(NEW_CARD, -2, today).reps).toBe(0);
    expect(review(NEW_CARD, 3.6, today).ease).toBe(2.5); // → 4
  });
});

describe("grades", () => {
  it("maps buttons to SM-2 quality", () => {
    expect(GRADE_QUALITY).toEqual({ again: 1, hard: 3, good: 4, easy: 5 });
    expect(reviewWithGrade(NEW_CARD, "again", today).reps).toBe(0);
    expect(reviewWithGrade(NEW_CARD, "good", today).due).toBe("2026-12-08");
  });
});

describe("dates / isDue", () => {
  it("formats local dates", () => {
    expect(toDateString(today)).toBe("2026-12-07");
    expect(toDateString(addDays(today, 30))).toBe("2027-01-06");
  });
  it("is due today or earlier, or when never scheduled", () => {
    expect(isDue({ due: null }, today)).toBe(true);
    expect(isDue({ due: "2026-12-07" }, today)).toBe(true);
    expect(isDue({ due: "2026-11-30" }, today)).toBe(true);
    expect(isDue({ due: "2026-12-08" }, today)).toBe(false);
    expect(isDue({ due: "2026-12-07T00:00:00Z" }, today)).toBe(true);
  });
});
