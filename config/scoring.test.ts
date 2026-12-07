import { describe, expect, it } from "vitest";
import {
  aggregateRubricRuns,
  bandGaps,
  mapPctToBand,
  OBJECTIVE_BAND_TABLES,
  overallBand,
  roundToHalfBand,
  weightedBand,
} from "./scoring";
import { computeCostUsd, priceFor } from "./pricing";
import { questionRange, SECTION_SPECS, TASK_SPECS, TASK_TYPES, totalTimeSec } from "./exam";

describe("roundToHalfBand", () => {
  it.each([
    [5.25, 5.5],
    [5.24, 5.0],
    [5.125, 5.0],
    [5.75, 6.0],
    [4.74, 4.5],
    [6.4, 6.0],
    [0.2, 1.0],
  ])("%d → %d", (input, expected) => expect(roundToHalfBand(input)).toBe(expected));

  it("is robust to float noise", () => {
    expect(roundToHalfBand((5 + 5.5 + 5 + 5.5) / 4)).toBe(5.5); // 5.25
    expect(roundToHalfBand(0.1 * 3 + 4.95)).toBe(5.5); // 5.25000000004
  });
});

describe("overallBand", () => {
  it("averages four sections and rounds half up (plan §0 example)", () => {
    expect(overallBand({ reading: 5.5, listening: 5.5, writing: 5, speaking: 5 })).toBe(5.5);
    expect(overallBand({ reading: 6, listening: 5.5, writing: 5, speaking: 4.5 })).toBe(5.5); // 5.25
    expect(overallBand({ reading: 5.5, listening: 5, writing: 5, speaking: 5 })).toBe(5.0); // 5.125
  });
  it("throws on a missing section", () => {
    // @ts-expect-error deliberately incomplete
    expect(() => overallBand({ reading: 5, listening: 5, writing: 5 })).toThrow();
  });
});

describe("bandGaps", () => {
  it("reports only positive gaps to target", () => {
    expect(bandGaps({ reading: 6, writing: 4.5 }, 5.5)).toEqual({ reading: 0, writing: 1 });
  });
});

describe("mapPctToBand", () => {
  const t = OBJECTIVE_BAND_TABLES.reading.harder;
  it("hits table points exactly", () => {
    expect(mapPctToBand(0.85, t)).toBe(5.5);
    expect(mapPctToBand(0.95, t)).toBe(6);
  });
  it("interpolates and clamps", () => {
    expect(mapPctToBand(0.8, t)).toBe(5.5); // 5.25 → 5.5
    expect(mapPctToBand(-1, t)).toBe(2.5);
    expect(mapPctToBand(2, t)).toBe(6);
  });
  it("easier route can never reach 5.5", () => {
    expect(mapPctToBand(1, OBJECTIVE_BAND_TABLES.reading.easier)).toBeLessThan(5.5);
    expect(mapPctToBand(1, OBJECTIVE_BAND_TABLES.listening.easier)).toBeLessThan(5.5);
  });
  it("tables are monotonic", () => {
    for (const sec of Object.values(OBJECTIVE_BAND_TABLES))
      for (const table of Object.values(sec))
        for (let i = 1; i < table.length; i++) {
          expect(table[i].pct).toBeGreaterThan(table[i - 1].pct);
          expect(table[i].band).toBeGreaterThanOrEqual(table[i - 1].band);
        }
  });
});

describe("aggregateRubricRuns", () => {
  it("averages two agreeing runs", () => {
    expect(aggregateRubricRuns([5, 5.5])).toEqual({ band: 5.5, needsThirdRun: false });
  });
  it("asks for a third run when runs disagree by > 0.5", () => {
    expect(aggregateRubricRuns([4, 5]).needsThirdRun).toBe(true);
  });
  it("takes the median of three", () => {
    expect(aggregateRubricRuns([4, 5, 5.5]).band).toBe(5);
  });
});

describe("weightedBand", () => {
  it("ignores missing components and renormalises", () => {
    expect(weightedBand({ a: 6, b: 4 }, { a: 0.5, b: 0.5, c: 1 })).toBe(5);
  });
});

describe("exam spec (2026 format)", () => {
  it("has all 12 new-format task types and no old-format ones", () => {
    expect(TASK_TYPES).toHaveLength(12);
    expect(TASK_TYPES).not.toContain("integrated_writing" as never);
  });
  it("matches §2 item counts", () => {
    const r = SECTION_SPECS.reading.modules.map(questionRange);
    const readingMax = r.reduce((s, x) => s + x.max, 0);
    const readingMin = r.reduce((s, x) => s + x.min, 0);
    expect(readingMin).toBeLessThanOrEqual(50);
    expect(readingMax).toBeGreaterThanOrEqual(46);
    const l = SECTION_SPECS.listening.modules.map(questionRange);
    expect(l.reduce((s, x) => s + x.min, 0)).toBeLessThanOrEqual(47);
    expect(l.reduce((s, x) => s + x.max, 0)).toBeGreaterThanOrEqual(47);
    expect(questionRange(SECTION_SPECS.writing.modules[0])).toEqual({ min: 12, max: 12 });
    expect(questionRange(SECTION_SPECS.speaking.modules[0])).toEqual({ min: 11, max: 11 });
  });
  it("totals ~90 minutes", () => {
    expect(totalTimeSec() / 60).toBe(90);
  });
  it("section of each task spec matches its module placement", () => {
    for (const spec of Object.values(SECTION_SPECS))
      for (const mod of spec.modules) for (const b of mod) expect(TASK_SPECS[b.taskType].section).toBe(spec.id);
  });
});

describe("pricing", () => {
  it("unknown models fall back to an expensive default", () => {
    expect(priceFor("no-such-model").known).toBe(false);
    expect(computeCostUsd({ model: "no-such-model", inputTokens: 1_000_000 })).toBe(15);
  });
  it("prices audio minutes", () => {
    expect(computeCostUsd({ model: "whisper-1", audioSeconds: 120 })).toBeCloseTo(0.012, 6);
  });
  it("prices verified models incl. cache and reasoning output", () => {
    // 10k input (2k cached, 1k cache-write) + 3k output on astra
    const c = computeCostUsd({ model: "gpt-6.2-astra", inputTokens: 10_000, cachedInputTokens: 2_000, cacheWriteTokens: 1_000, outputTokens: 3_000 });
    expect(c).toBeCloseTo((7_000 * 8 + 2_000 * 0.4 + 1_000 * 10 + 3_000 * 40) / 1e6, 6);
  });
  it("applies the flex discount", () => {
    const std = computeCostUsd({ model: "gpt-6.1-terra", inputTokens: 1_000_000 });
    expect(computeCostUsd({ model: "gpt-6.1-terra", inputTokens: 1_000_000, serviceTier: "flex" })).toBe(std / 2);
    expect(std).toBe(1);
  });
  it("honours MODEL_PRICES_JSON overrides", () => {
    process.env.MODEL_PRICES_JSON = JSON.stringify({ x: { inputPer1M: 1, outputPer1M: 2 } });
    expect(computeCostUsd({ model: "x", inputTokens: 500_000, outputTokens: 500_000 })).toBe(1.5);
    delete process.env.MODEL_PRICES_JSON;
  });
});
