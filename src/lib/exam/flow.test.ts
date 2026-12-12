import { describe, expect, it } from "vitest";
import { buildReport, isRouted, moduleItems, modulesOf, routeAfterModule1, sectionsOf, type ExamAnswer, type ExamStructure } from "./flow";
import { MANUAL_RULES, ADAPTIVE_RULES, routeForFixedLevel } from "./rules";

const S: ExamStructure = {
  slots: [
    { section: "reading", module: 1, route: "base", taskType: "read_daily_life", level: "C1", items: ["r1", "r2"] },
    { section: "reading", module: 2, route: "harder", taskType: "read_daily_life", level: "C2", items: ["h1"] },
    { section: "reading", module: 2, route: "easier", taskType: "read_daily_life", level: "B2", items: ["e1"] },
    { section: "writing", module: 1, route: "base", taskType: "build_a_sentence", level: "C1", items: ["b1"] },
    { section: "writing", module: 1, route: "base", taskType: "write_email", level: "C1", items: ["w1"] },
  ],
};
const ans = (p: Partial<ExamAnswer>): ExamAnswer => ({ itemId: "x", taskType: "read_daily_life", section: "reading", module: 1, difficulty: 0, correct: 0, total: 3, ...p });

describe("exam flow", () => {
  it("order, modules and routing", () => {
    expect(sectionsOf(S)).toEqual(["reading", "writing"]);
    expect(isRouted(S, "reading")).toBe(true);
    expect(isRouted(S, "writing")).toBe(false);
    expect(modulesOf(S, "reading")).toEqual([1, 2]);
    expect(moduleItems(S, "reading", 1)).toEqual(["r1", "r2"]);
    expect(moduleItems(S, "reading", 2, "harder")).toEqual(["h1"]);
    expect(moduleItems(S, "reading", 2, "easier")).toEqual(["e1"]);
  });
  it("module 2: harder at ≥ 60 % in module 1, easier below", () => {
    expect(routeAfterModule1([ans({ correct: 2 }), ans({ correct: 2 })], "reading")).toBe("harder");
    expect(routeAfterModule1([ans({ correct: 1 }), ans({ correct: 2 })], "reading")).toBe("easier");
  });
  it("report: harder route can reach 6, easier is capped; overall only with 4 sections", () => {
    const strong = [ans({ correct: 3 }), ans({ correct: 3 }), ans({ module: 2, difficulty: 200, correct: 3 })];
    const r1 = buildReport(S, "adaptive", strong, { reading: "harder" });
    expect(r1.sections.reading!.band).toBe(6);
    const r2 = buildReport(S, "adaptive", strong, { reading: "easier" });
    expect(r2.sections.reading!.band).toBeLessThanOrEqual(4.5);
    expect(r1.report.overall).toBeNull();
    expect(r1.report.missing).toEqual(expect.arrayContaining(["listening", "speaking"]));
  });
  it("writing combines Build a Sentence % with rated tasks", () => {
    const r = buildReport(S, "adaptive", [ans({ section: "writing", taskType: "build_a_sentence", correct: 1, total: 1 }), ans({ section: "writing", taskType: "write_email", total: 0, band: 5 })], {});
    expect(r.sections.writing!.band).toBeGreaterThanOrEqual(5);
  });
  it("manual levels map to fitting band tables; notes quote the real numbers", () => {
    expect(routeForFixedLevel("B2")).toBe("easier");
    expect(routeForFixedLevel("C1")).toBe("unrouted");
    expect(routeForFixedLevel("C2")).toBe("harder");
    expect(ADAPTIVE_RULES.join(" ")).toMatch(/60 %/);
    expect(MANUAL_RULES.join(" ")).toMatch(/at most band 4\.5/);
  });
});
