import { describe, expect, it } from "vitest";
import { scoreBas, scoreCtw, scoreMcq } from "./score";

describe("scoreCtw", () => {
  const key = {
    blanks: [
      { id: 0, word: "However", answer: "ever" },
      { id: 1, word: "depends", answer: "ends" },
    ],
  };
  const cats = [
    { id: 0, category: "function_word" },
    { id: 1, category: "collocation" },
  ];
  it("is case-insensitive and logs categories for misses", () => {
    const s = scoreCtw(key, ["EVER", "end"], cats);
    expect(s).toMatchObject({ correct: 1, total: 2, marks: [true, false] });
    expect(s.errors).toEqual([{ category: "ctw_collocation", detail: { blank: 2, expected: "depends", given: "end" } }]);
  });
});

describe("scoreMcq", () => {
  const content = {
    title: "t",
    text: "x",
    questions: [
      { id: 0, type: "main_idea", stem: "a", quoted_word: "", options: ["1", "2", "3", "4"] },
      { id: 1, type: "inference", stem: "b", quoted_word: "", options: ["1", "2", "3", "4"] },
    ],
  };
  it("marks answers and records the question type of wrong ones", () => {
    const s = scoreMcq(content, { answers: [2, 0] }, [2, 3]);
    expect(s.marks).toEqual([true, false]);
    expect(s.errors[0].category).toBe("inference");
  });
  it("unanswered counts as wrong", () => expect(scoreMcq(content, { answers: [2, 0] }, [null, 0]).correct).toBe(1));
});

describe("scoreBas", () => {
  const key = { order: [0, 1, 2], alternatives: [[1, 0, 2]], distractor_ids: [3], sentence: "a b c." };
  it("accepts the key and validated alternatives", () => {
    expect(scoreBas(key, [0, 1, 2], "f").correct).toBe(1);
    expect(scoreBas(key, [1, 0, 2], "f").correct).toBe(1);
  });
  it("rejects using the distractor", () => {
    const s = scoreBas(key, [0, 1, 3, 2], "embedded question");
    expect(s.correct).toBe(0);
    expect(s.errors[0]).toMatchObject({ category: "word_order", detail: { focus: "embedded question" } });
  });
});
