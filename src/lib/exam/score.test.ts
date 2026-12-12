import { describe, expect, it } from "vitest";
import { MODULE_2_ROUTING_THRESHOLD } from "@config/scoring";
import {
  difficultyWeight,
  examReport,
  module1Pct,
  objectiveSectionBand,
  routeModule2,
  weightedPct,
  writingSectionBand,
  type ObjectiveResponse,
} from "./score";

const r = (difficulty: number, correct: number, total: number, module: 1 | 2 = 1): ObjectiveResponse => ({
  difficulty,
  correct,
  total,
  module,
});

describe("difficulty weighting", () => {
  it("weights B2 1, C1 1.5, C2 2 and clamps", () => {
    expect(difficultyWeight(-200)).toBe(1);
    expect(difficultyWeight(0)).toBe(1.5);
    expect(difficultyWeight(200)).toBe(2);
    expect(difficultyWeight(800)).toBe(2);
    expect(difficultyWeight(-800)).toBe(0.5);
  });
  it("counts hard items more", () => {
    // 10/10 on C2, 0/10 on B2 → 20 / 30
    expect(weightedPct([r(200, 10, 10), r(-200, 0, 10)])).toBeCloseTo(2 / 3, 10);
    expect(weightedPct([r(200, 0, 10), r(-200, 10, 10)])).toBeCloseTo(1 / 3, 10);
    expect(weightedPct([])).toBe(0);
    expect(weightedPct([r(0, 15, 10)])).toBe(1); // correct clamped
  });
});

describe("routing", () => {
  it("routes at the threshold", () => {
    expect(MODULE_2_ROUTING_THRESHOLD).toBe(0.6);
    expect(routeModule2(0.6)).toBe("harder");
    expect(routeModule2(0.95)).toBe("harder");
    expect(routeModule2(0.5999)).toBe("easier");
    expect(routeModule2(0)).toBe("easier");
  });
  it("module1Pct ignores module 2 and is unweighted", () => {
    expect(module1Pct([r(200, 6, 10), r(-200, 0, 10, 2)])).toBeCloseTo(0.6, 10);
    expect(module1Pct([])).toBe(0);
  });
});

describe("objectiveSectionBand", () => {
  const strong = [r(0, 23, 24, 1), r(200, 22, 24, 2)];
  it("harder route can reach 5.5+", () => {
    const res = objectiveSectionBand("reading", strong, "harder");
    expect(res.band).toBeGreaterThanOrEqual(5.5);
    expect(res.estimate).toBe(true);
    expect(res.pct).toBeGreaterThan(0.9);
  });
  it("easier route is capped below 5.5 even when perfect", () => {
    const perfect = [r(0, 24, 24, 1), r(-200, 24, 24, 2)];
    expect(objectiveSectionBand("listening", perfect, "easier").band).toBe(4.5);
    expect(objectiveSectionBand("listening", perfect, "harder").band).toBe(6);
  });
  it("uses the unrouted table for practice", () => {
    expect(objectiveSectionBand("reading", [r(0, 75, 100)], "unrouted").band).toBe(4.5);
  });
  it("throws without scored questions", () => {
    expect(() => objectiveSectionBand("reading", [], "harder")).toThrow();
  });
});

describe("writingSectionBand", () => {
  it("combines BaS %, email and discussion with 0.3/0.3/0.4", () => {
    // BaS 0.85 → 5.0 on reading.unrouted; 0.3·5 + 0.3·5 + 0.4·6 = 5.4 → 5.5
    const res = writingSectionBand([
      { taskType: "build_a_sentence", pct: 0.85 },
      { taskType: "write_email", band: 5 },
      { taskType: "write_academic_discussion", band: 6 },
    ]);
    expect(res.components).toEqual({ build_a_sentence: 5, write_email: 5, write_academic_discussion: 6 });
    expect(res.band).toBe(5.5);
    // weights matter: discussion 4 instead → 0.3·5 + 0.3·5 + 0.4·4 = 4.6 → 4.5
    expect(
      writingSectionBand([
        { taskType: "build_a_sentence", pct: 0.85 },
        { taskType: "write_email", band: 5 },
        { taskType: "write_academic_discussion", band: 4 },
      ]).band,
    ).toBe(4.5);
  });
  it("renormalises when parts are missing", () => {
    // (0.3·4 + 0.4·6) / 0.7 = 5.14 → 5.0
    expect(
      writingSectionBand([
        { taskType: "write_email", band: 4 },
        { taskType: "write_academic_discussion", band: 6 },
      ]).band,
    ).toBe(5);
    expect(writingSectionBand([{ taskType: "write_email", band: 4.5 }]).band).toBe(4.5);
  });
  it("averages repeated parts", () => {
    const res = writingSectionBand([
      { taskType: "build_a_sentence", pct: 1 },
      { taskType: "build_a_sentence", pct: 0.7 },
    ]);
    expect(res.components.build_a_sentence).toBe(5); // mean 0.85
  });
  it("throws when nothing is scored", () => {
    expect(() => writingSectionBand([])).toThrow();
  });
});

describe("examReport", () => {
  it("computes the overall only when all four are present", () => {
    const full = examReport({ reading: 6, listening: 5.5, writing: 5, speaking: 4.5 });
    expect(full.overall).toBe(5.5); // 5.25 → 5.5
    expect(full.partialMean).toBe(5.5);
    expect(full.missing).toEqual([]);
  });
  it("reports a partial mean otherwise", () => {
    const part = examReport({ reading: 5.5, writing: 5 });
    expect(part.overall).toBeNull();
    expect(part.partialMean).toBe(5.5); // 5.25 → 5.5
    expect(part.missing).toEqual(["listening", "speaking"]);
    expect(part.sections).toEqual({ reading: 5.5, writing: 5 });
  });
  it("handles empty / NaN input", () => {
    const empty = examReport({ reading: Number.NaN });
    expect(empty).toEqual({ sections: {}, overall: null, partialMean: null, missing: ["reading", "listening", "writing", "speaking"] });
  });
});
