import { describe, expect, it } from "vitest";
import { planTrim } from "./trim";
import { stripLabel } from "./tasks/listening";

const ok = { natural_english: true, matches_task_format: true, no_answer_leakage: true, distractors_plausible: true, accurate_and_appropriate: true };
const base = { checks: ok, flagged: [], blindIssues: [], count: 5, min: 3, keepFirst: true };

describe("planTrim", () => {
  it("drops the flagged questions when only question-level checks failed", () => {
    expect(planTrim({ ...base, checks: { ...ok, no_answer_leakage: false, distractors_plausible: false }, flagged: [2, 4] })).toEqual([1, 3]);
  });
  it("also drops questions the blind solver got wrong or found ambiguous", () => {
    expect(planTrim({ ...base, checks: { ...ok, distractors_plausible: false }, flagged: [3], blindIssues: ["Q5: option 1 is also defensible"] })).toEqual([2, 4]);
    expect(planTrim({ ...base, blindIssues: ["Q2: key 1, blind solver chose 3"] })).toEqual([1]);
  });
  it("never salvages a problem with the text itself", () => {
    expect(planTrim({ ...base, checks: { ...ok, natural_english: false, no_answer_leakage: false }, flagged: [2] })).toBeNull();
    expect(planTrim({ ...base, checks: { ...ok, accurate_and_appropriate: false }, flagged: [2] })).toBeNull();
    expect(planTrim({ ...base, checks: { ...ok, matches_task_format: false }, flagged: [2] })).toBeNull();
    expect(planTrim({ ...base, blindIssues: ["validator answered 4 of 5 questions"] })).toBeNull();
  });
  it("keeps the main-idea question and the format minimum", () => {
    expect(planTrim({ ...base, checks: { ...ok, no_answer_leakage: false }, flagged: [1] })).toBeNull();
    expect(planTrim({ ...base, checks: { ...ok, no_answer_leakage: false }, flagged: [2, 3, 4] })).toBeNull(); // 2 left < 3
    expect(planTrim({ ...base, count: 3, keepFirst: false, min: 2, checks: { ...ok, no_answer_leakage: false }, flagged: [1] })).toEqual([0]);
  });
  it("needs something to point at a question", () => {
    expect(planTrim({ ...base, checks: { ...ok, no_answer_leakage: false }, flagged: [] })).toBeNull();
    expect(planTrim({ ...base, checks: { ...ok, no_answer_leakage: false }, flagged: [9] })).toBeNull();
  });
});

describe("stripLabel", () => {
  it("removes a speaker label that TTS would read aloud", () => {
    expect(stripLabel("Professor: So today we'll look at maps.")).toBe("So today we'll look at maps.");
    expect(stripLabel("(Professor): Right.")).toBe("Right.");
    expect(stripLabel("Dr. Patel: Okay.")).toBe("Okay.");
    expect(stripLabel("Professors often say: think again.")).toBe("Professors often say: think again.");
  });
});
