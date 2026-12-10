import { describe, expect, it } from "vitest";
import { FOCUS_SPECS, focusTaskType } from "./focus";
import { CATEGORY_LABELS } from "../src/lib/practice/score";

describe("focus specs", () => {
  it("cover every logged error category", () => {
    for (const cat of Object.keys(CATEGORY_LABELS)) {
      if (cat === "writing_punctuation" || cat === "writing_other" || cat === "speaking_other") continue; // drilled where they occurred
      expect(FOCUS_SPECS[cat], cat).toBeDefined();
    }
  });
  it("score Complete the Words items by matching blank categories", () => {
    const item = {
      task_type: "complete_the_words",
      content: {},
      explanation: { blanks: [{ category: "collocation" }, { category: "collocation" }, { category: "vocabulary" }] },
    };
    expect(FOCUS_SPECS.ctw_collocation.score(item)).toBe(2);
    expect(FOCUS_SPECS.ctw_morphology.score(item)).toBe(0);
  });
  it("score reading items by question type", () => {
    const item = { task_type: "read_daily_life", content: { questions: [{ type: "inference" }, { type: "detail" }] }, explanation: {} };
    expect(FOCUS_SPECS.inference.score(item)).toBe(1);
  });
  it("routes writing grammar errors to sentence building", () => {
    expect(focusTaskType("writing_article", ["write_email"])).toBe("build_a_sentence");
    expect(focusTaskType("writing_preposition", ["write_email"])).toBe("complete_the_words");
  });
  it("reading categories drill the task type where the errors happened", () => {
    expect(focusTaskType("inference", ["read_daily_life"])).toBe("read_daily_life");
  });
});
