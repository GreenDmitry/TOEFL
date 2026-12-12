import { describe, expect, it } from "vitest";
import { ELO } from "@config/scoring";
import { rng } from "@/lib/bank/text";
import {
  ABILITY_LIMIT,
  bandFromAbility,
  difficultyToLevel,
  expectedScore,
  INITIAL_ABILITY,
  kFactor,
  levelForAbility,
  pickTargetDifficulty,
  uncertaintyFor,
  updateAbility,
  updateDifficulty,
  type AbilityState,
} from "./elo";

describe("expectedScore", () => {
  it("is 0.5 at equal ratings and 10/11 at +400", () => {
    expect(expectedScore(0, 0)).toBeCloseTo(0.5, 10);
    expect(expectedScore(400, 0)).toBeCloseTo(10 / 11, 10);
    expect(expectedScore(0, 400)).toBeCloseTo(1 / 11, 10);
  });
  it("increases with ability and decreases with difficulty", () => {
    const xs = [-400, -200, 0, 200, 400];
    for (let i = 1; i < xs.length; i++) {
      expect(expectedScore(xs[i], 0)).toBeGreaterThan(expectedScore(xs[i - 1], 0));
      expect(expectedScore(0, xs[i])).toBeLessThan(expectedScore(0, xs[i - 1]));
    }
  });
});

describe("kFactor / uncertainty decay", () => {
  it("starts at kInitial and decays monotonically to kMin", () => {
    expect(kFactor(0)).toBe(ELO.kInitial);
    expect(kFactor(12)).toBeCloseTo(24, 10);
    for (let n = 1; n < 200; n++) expect(kFactor(n)).toBeLessThanOrEqual(kFactor(n - 1));
    expect(kFactor(60)).toBe(ELO.kMin);
    expect(kFactor(1000)).toBe(ELO.kMin);
  });
  it("uncertainty shrinks from 350 to the 60 floor", () => {
    expect(uncertaintyFor(0)).toBe(350);
    expect(uncertaintyFor(60)).toBeCloseTo(87.5, 10);
    expect(uncertaintyFor(10_000)).toBe(60);
  });
});

describe("updateAbility", () => {
  it("moves up on success, down on failure, scaled by surprise", () => {
    const up = updateAbility(INITIAL_ABILITY, 0, 1);
    const down = updateAbility(INITIAL_ABILITY, 0, 0);
    expect(up.ability).toBeCloseTo(24, 10); // 48 · (1 − 0.5)
    expect(down.ability).toBeCloseTo(-24, 10);
    // beating a harder item is worth more
    expect(updateAbility(INITIAL_ABILITY, 200, 1).ability).toBeGreaterThan(up.ability);
    // partial credit at expectation leaves ability unchanged
    expect(updateAbility(INITIAL_ABILITY, 0, 0.5).ability).toBeCloseTo(0, 10);
  });
  it("is monotone in score", () => {
    const out = [0, 0.25, 0.5, 0.75, 1].map((s) => updateAbility(INITIAL_ABILITY, 0, s).ability);
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1]);
  });
  it("increments n and shrinks uncertainty", () => {
    const s = updateAbility(INITIAL_ABILITY, 0, 1);
    expect(s.n).toBe(1);
    expect(s.uncertainty).toBeLessThan(350);
  });
  it("clamps ability and score", () => {
    const top: AbilityState = { ability: 790, uncertainty: 60, n: 0 };
    expect(updateAbility(top, 800, 1).ability).toBe(ABILITY_LIMIT);
    expect(updateAbility(INITIAL_ABILITY, 0, 5).ability).toBeCloseTo(24, 10);
    expect(updateAbility(INITIAL_ABILITY, 0, -3).ability).toBeCloseTo(-24, 10);
    expect(updateAbility(INITIAL_ABILITY, 0, Number.NaN).ability).toBeCloseTo(-24, 10);
  });
  it("converges on a simulated learner (true ability 120, 60 responses)", () => {
    const TRUE = 120;
    for (const seed of [1, 2, 3, 42, 2026]) {
      const r = rng(seed);
      let s: AbilityState = { ...INITIAL_ABILITY };
      for (let i = 0; i < 60; i++) {
        const d = pickTargetDifficulty(s.ability) + (r() - 0.5) * 100;
        // a set of 5 questions → fraction correct
        let correct = 0;
        for (let q = 0; q < 5; q++) if (r() < expectedScore(TRUE, d)) correct++;
        s = updateAbility(s, d, correct / 5);
      }
      expect(Math.abs(s.ability - TRUE)).toBeLessThanOrEqual(60);
      expect(s.n).toBe(60);
    }
  });
});

describe("updateDifficulty", () => {
  it("makes an item easier when learners beat expectation, harder otherwise", () => {
    expect(updateDifficulty(0, 0, 1)).toBeCloseTo(-4, 10); // 8 · 0.5
    expect(updateDifficulty(0, 0, 0)).toBeCloseTo(4, 10);
    expect(updateDifficulty(0, 0, 1, 16)).toBeCloseTo(-8, 10);
    expect(updateDifficulty(-ABILITY_LIMIT, 800, 1)).toBe(-ABILITY_LIMIT);
  });
});

describe("pickTargetDifficulty", () => {
  it("yields ~70 % expected success by default", () => {
    for (const a of [-300, 0, 150]) {
      const d = pickTargetDifficulty(a);
      expect(d).toBeLessThan(a);
      expect(expectedScore(a, d)).toBeCloseTo(ELO.drillTargetSuccess, 10);
    }
    expect(pickTargetDifficulty(0)).toBeCloseTo(-147.2, 1);
  });
  it("supports other targets and clamps extremes", () => {
    expect(pickTargetDifficulty(100, 0.5)).toBeCloseTo(100, 10);
    expect(expectedScore(0, pickTargetDifficulty(0, 0.9))).toBeCloseTo(0.9, 10);
    expect(Number.isFinite(pickTargetDifficulty(0, 1))).toBe(true);
    expect(Number.isFinite(pickTargetDifficulty(0, 0))).toBe(true);
  });
});

describe("levels and bands", () => {
  it("maps to the nearest CEFR baseline, ties going down", () => {
    expect(levelForAbility(-500)).toBe("B2");
    expect(levelForAbility(-100)).toBe("B2");
    expect(levelForAbility(-99)).toBe("C1");
    expect(levelForAbility(100)).toBe("C1");
    expect(levelForAbility(101)).toBe("C2");
    expect(difficultyToLevel(250)).toBe("C2");
  });
  it("maps ability to a provisional half band", () => {
    expect(bandFromAbility(0)).toBe(5);
    expect(bandFromAbility(200)).toBe(6);
    expect(bandFromAbility(-200)).toBe(4);
    expect(bandFromAbility(100)).toBe(5.5);
    expect(bandFromAbility(60)).toBe(5.5); // 5.3 → 5.5
    expect(bandFromAbility(1000)).toBe(6);
    expect(bandFromAbility(-1000)).toBe(1);
  });
});
