import { describe, expect, it } from "vitest";
import { SECTION_SPECS, type CefrLevel, type TaskType } from "@config/exam";
import {
  bucketKey,
  estimateGeneration,
  planAssembly,
  requiredSlots,
  type Inventory,
  type Slot,
} from "./assemble";

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${i}`);
const allIds = (plan: ReturnType<typeof planAssembly>) =>
  plan.assignments.flatMap((a) => a.items.map((i) => i.itemId)).filter((x): x is string => x !== null);

describe("requiredSlots", () => {
  it("plans both module-2 routes for adaptive sections", () => {
    const slots = requiredSlots({ scope: "section", sections: ["reading"], difficulty: "adaptive" });
    const m1 = slots.filter((s) => s.module === 1);
    const harder = slots.filter((s) => s.route === "harder");
    const easier = slots.filter((s) => s.route === "easier");
    expect(m1.every((s) => s.route === "base" && s.level === "C1")).toBe(true);
    expect(harder.every((s) => s.module === 2 && s.level === "C2")).toBe(true);
    expect(easier.every((s) => s.module === 2 && s.level === "B2")).toBe(true);
    const layout = SECTION_SPECS.reading.modules[1].map((b) => [b.taskType, b.sets]);
    expect(harder.map((s) => [s.taskType, s.sets])).toEqual(layout);
    expect(easier.map((s) => [s.taskType, s.sets])).toEqual(layout);
    expect(slots).toHaveLength(m1.length + 2 * layout.length);
  });

  it("uses C1 for non-adaptive sections when difficulty is adaptive", () => {
    const slots = requiredSlots({ scope: "section", sections: ["writing", "speaking"], difficulty: "adaptive" });
    expect(slots.every((s) => s.level === "C1" && s.route === "base" && s.module === 1)).toBe(true);
    expect(slots.map((s) => s.taskType)).toEqual([
      "build_a_sentence",
      "write_email",
      "write_academic_discussion",
      "listen_and_repeat",
      "take_an_interview",
    ]);
    expect(slots[0].sets).toBe(10);
  });

  it("puts every module at a fixed level on the base route", () => {
    const slots = requiredSlots({ scope: "full", difficulty: "C2" });
    expect(slots.every((s) => s.level === "C2" && s.route === "base")).toBe(true);
    expect(slots.filter((s) => s.section === "listening" && s.module === 2)).toHaveLength(4);
    expect([...new Set(slots.map((s) => s.section))]).toEqual(["reading", "listening", "writing", "speaking"]);
  });

  it("full adaptive mock includes speaking and both routes for R and L", () => {
    const slots = requiredSlots({ scope: "full", difficulty: "adaptive" });
    expect(slots.some((s) => s.section === "speaking")).toBe(true);
    for (const sec of ["reading", "listening"] as const) {
      expect(slots.some((s) => s.section === sec && s.route === "harder")).toBe(true);
      expect(slots.some((s) => s.section === sec && s.route === "easier")).toBe(true);
    }
  });

  it("orders requested sections in test order and dedupes", () => {
    const slots = requiredSlots({ scope: "section", sections: ["writing", "reading", "writing"], difficulty: "B2" });
    expect([...new Set(slots.map((s) => s.section))]).toEqual(["reading", "writing"]);
    expect(slots.filter((s) => s.taskType === "write_email")).toHaveLength(1);
  });

  it("task_type scope gives one block", () => {
    expect(
      requiredSlots({ scope: "task_type", taskTypes: [{ taskType: "listen_academic_talk", sets: 3 }], difficulty: "adaptive" }),
    ).toEqual([{ section: "listening", module: 1, route: "base", taskType: "listen_academic_talk", level: "C1", sets: 3 }]);
    expect(() => requiredSlots({ scope: "task_type", taskTypes: [], difficulty: "C1" })).toThrow();
  });

  it("custom scope combines sections and task-type blocks", () => {
    const slots = requiredSlots({
      scope: "custom",
      sections: ["speaking"],
      taskTypes: [
        { taskType: "write_email", sets: 2 },
        { taskType: "complete_the_words", sets: 1 },
      ],
      difficulty: "B2",
    });
    expect(slots.map((s) => [s.section, s.taskType, s.sets, s.level])).toEqual([
      ["speaking", "listen_and_repeat", 1, "B2"],
      ["speaking", "take_an_interview", 1, "B2"],
      ["writing", "write_email", 2, "B2"],
      ["reading", "complete_the_words", 1, "B2"],
    ]);
    expect(() => requiredSlots({ scope: "custom", difficulty: "C1" })).toThrow();
    expect(() =>
      requiredSlots({ scope: "custom", taskTypes: [{ taskType: "write_email", sets: 0 }], difficulty: "C1" }),
    ).toThrow();
  });

  it("section scope requires sections", () => {
    expect(() => requiredSlots({ scope: "section", difficulty: "C1" })).toThrow();
  });
});

describe("planAssembly", () => {
  const slot = (taskType: TaskType, level: CefrLevel, sets: number): Slot => ({
    section: "reading",
    module: 1,
    route: "base",
    taskType,
    level,
    sets,
  });
  // need 5 read_daily_life/C1 (3 + 2) and 1 complete_the_words/C1
  const slots: Slot[] = [
    slot("read_daily_life", "C1", 3),
    slot("complete_the_words", "C1", 1),
    slot("read_daily_life", "C1", 2),
  ];
  const inventory: Inventory = {
    "read_daily_life/C1": { untouched: ids("u", 2), used: ids("x", 10) },
    "complete_the_words/C1": { untouched: ids("w", 4), used: [] },
  };

  it("prefers untouched and reports shortages", () => {
    const plan = planAssembly(slots, inventory, { strategy: "untouched_only", seed: 1 });
    expect(plan.missing).toEqual({ "read_daily_life/C1": 3 });
    expect(plan.shortages).toEqual([
      { bucket: "read_daily_life/C1", taskType: "read_daily_life", level: "C1", needed: 5, untouchedAvailable: 2, missing: 3 },
    ]);
    expect(plan.summary).toMatchObject({ needed: 6, untouched: 3, used: 0, toGenerate: 0, unfilled: 3 });
    expect(plan.complete).toBe(false);
    expect(plan.assignments.map((a) => a.items.length)).toEqual([3, 1, 2]);
    // untouched ones fill the first slots of the bucket
    expect(plan.assignments[0].items.slice(0, 2).every((i) => i.source === "untouched")).toBe(true);
    expect(plan.assignments[2].items.every((i) => i.source === "unfilled" && i.itemId === null)).toBe(true);
  });

  it("mix_used fills the rest with random used items", () => {
    const plan = planAssembly(slots, inventory, { strategy: "mix_used", seed: 7 });
    expect(plan.summary).toMatchObject({ untouched: 3, used: 3, toGenerate: 0, unfilled: 0 });
    expect(plan.complete).toBe(true);
    const used = plan.assignments.flatMap((a) => a.items).filter((i) => i.source === "used");
    expect(used.every((i) => i.itemId?.startsWith("x-"))).toBe(true);
  });

  it("mix_used leaves unfilled when used items run out", () => {
    const inv: Inventory = { "read_daily_life/C1": { untouched: ["a"], used: ["b"] } };
    const plan = planAssembly([slot("read_daily_life", "C1", 4)], inv, { strategy: "mix_used" });
    expect(plan.summary).toMatchObject({ untouched: 1, used: 1, unfilled: 2 });
  });

  it("generate_missing marks the remainder for generation", () => {
    const plan = planAssembly(slots, inventory, { strategy: "generate_missing", seed: 3 });
    expect(plan.summary).toMatchObject({ untouched: 3, used: 0, toGenerate: 3, unfilled: 0 });
    expect(plan.summary.generateByTaskType).toEqual({ read_daily_life: 3 });
    expect(plan.complete).toBe(true);
  });

  it("generate_missing respects maxGenerate", () => {
    const plan = planAssembly(slots, inventory, { strategy: "generate_missing", maxGenerate: 1 });
    expect(plan.summary).toMatchObject({ toGenerate: 1, unfilled: 2 });
  });

  it("generate_then_mix generates up to the cap then mixes used", () => {
    const plan = planAssembly(slots, inventory, { strategy: "generate_then_mix", maxGenerate: 2, seed: 5 });
    expect(plan.summary).toMatchObject({ untouched: 3, toGenerate: 2, used: 1, unfilled: 0 });
    const order = plan.assignments.flatMap((a) => a.items.map((i) => i.source));
    // generation is consumed in slot order, before used items
    expect(order).toEqual(["untouched", "untouched", "generate", "untouched", "generate", "used"]);
  });

  it("never assigns an item twice, even across buckets and lists", () => {
    const inv: Inventory = {
      "read_daily_life/C1": { untouched: ["a", "b", "a"], used: ["a", "c", "shared"] },
      "read_daily_life/C2": { untouched: ["shared", "b"], used: ["c", "d"] },
    };
    const s = [slot("read_daily_life", "C1", 4), slot("read_daily_life", "C2", 4)];
    const plan = planAssembly(s, inv, { strategy: "mix_used", seed: 11 });
    const got = allIds(plan);
    expect(new Set(got).size).toBe(got.length);
    expect(plan.summary.needed).toBe(8);
  });

  it("is deterministic by seed and varies with it", () => {
    const big: Inventory = { "read_daily_life/C1": { untouched: ids("u", 30), used: [] } };
    const s = [slot("read_daily_life", "C1", 5)];
    const a = allIds(planAssembly(s, big, { strategy: "untouched_only", seed: 1 }));
    const b = allIds(planAssembly(s, big, { strategy: "untouched_only", seed: 1 }));
    const c = allIds(planAssembly(s, big, { strategy: "untouched_only", seed: 2 }));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("plans a full adaptive reading section with separate route buckets", () => {
    const s = requiredSlots({ scope: "section", sections: ["reading"], difficulty: "adaptive" });
    const plan = planAssembly(s, {}, { strategy: "generate_missing" });
    expect(plan.summary.needed).toBe(5 * 3); // (1 + 3 + 1) sets × (m1 + harder + easier)
    expect(Object.keys(plan.missing).sort()).toEqual(
      ["complete_the_words", "read_daily_life", "read_academic_passage"]
        .flatMap((t) => ["B2", "C1", "C2"].map((l) => bucketKey(t as TaskType, l as CefrLevel)))
        .sort(),
    );
    expect(plan.missing["read_daily_life/C2"]).toBe(3);
  });
});

describe("estimateGeneration", () => {
  it("prices per task type with defaults", () => {
    const est = estimateGeneration(
      { toGenerate: 10, generateByTaskType: { read_daily_life: 6, listen_academic_talk: 4 } },
      { perItemUsd: { listen_academic_talk: 0.25 } },
    );
    expect(est.usd).toBeCloseTo(6 * 0.1 + 4 * 0.25, 10);
    expect(est.minutes).toBe(3); // ceil(10/4) = 3 waves × 60 s
  });
  it("handles a bare count and custom throughput", () => {
    expect(estimateGeneration({ toGenerate: 0 })).toEqual({ usd: 0, minutes: 0 });
    expect(estimateGeneration({ toGenerate: 5 }, { perItemSec: 30, concurrency: 1 })).toEqual({ usd: 0.5, minutes: 2.5 });
  });
});
