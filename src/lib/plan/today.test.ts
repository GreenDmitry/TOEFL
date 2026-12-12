import { describe, expect, it } from "vitest";
import { examEvery, planToday, weakestSection, type PlanInput } from "./today";
import { predictOverall, predictSections } from "../adaptive/predict";

const base: PlanInput = {
  minutes: 30,
  daysLeft: 60,
  target: 5.5,
  predicted: { reading: 5, listening: 4, writing: 4.5, speaking: 5 },
  ability: { listen_academic_talk: -100, listen_conversation: 50, listen_choose_response: 80, listen_announcement: 20 },
  weak: [{ label: "Inference", href: "/practice/read_daily_life?focus=inference" }],
  vocabDue: 12,
  daysSinceExam: 2,
  done: { taskTypes: [], vocab: false, exam: false, drill: false },
};

describe("daily plan", () => {
  it("fits the minutes: vocab, weak spot, weakest section", () => {
    const p = planToday(base);
    expect(p.map((b) => b.id)).toEqual(["vocab", "drill", "practice"]);
    expect(p.reduce((s, b) => s + b.minutes, 0)).toBe(30);
    expect(p[2].title).toBe("Practise Listen to an Academic Talk");
  });
  it("exams get more frequent near the test", () => {
    expect([examEvery(null), examEvery(60), examEvery(20), examEvery(5)]).toEqual([7, 7, 4, 2]);
    const p = planToday({ ...base, minutes: 60, daysLeft: 20, daysSinceExam: 5 });
    expect(p.find((b) => b.id === "exam")?.title).toBe("Listening section test");
    expect(planToday({ ...base, minutes: 120, daysSinceExam: null }).find((b) => b.id === "exam")?.title).toBe("Full mock exam");
  });
  it("unpractised sections are the weakest", () => {
    expect(weakestSection({ target: 5.5, predicted: { reading: 5, listening: 4, writing: 4.5 } })).toBe("speaking");
  });
  it("done flags come through", () => {
    const p = planToday({ ...base, done: { taskTypes: ["listen_academic_talk"], vocab: true, exam: false, drill: false } });
    expect(p.find((b) => b.id === "vocab")!.done).toBe(true);
    expect(p.find((b) => b.id === "practice")!.done).toBe(true);
  });
});

describe("band prediction", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  it("practice estimates per section; exam results blend in when recent", () => {
    const skills = new Map([
      ["read_daily_life", { ability: 0, uncertainty: 80, n: 20 }],
      ["complete_the_words", { ability: 100, uncertainty: 80, n: 20 }],
    ] as const);
    const p1 = predictSections(skills as never, [], now);
    expect(p1.reading).toMatchObject({ band: 5.5, source: "practice", confident: true });
    const p2 = predictSections(skills as never, [{ finished_at: "2026-12-10T10:00:00Z", section_bands: { reading: 4 } }], now);
    expect(p2.reading).toMatchObject({ source: "both" });
    expect(p2.reading!.band).toBe(4.5);
    const old = predictSections(skills as never, [{ finished_at: "2026-10-01T10:00:00Z", section_bands: { reading: 3 } }], now);
    expect(old.reading!.source).toBe("practice");
    expect(predictOverall(p1)).toBeNull();
  });
});
