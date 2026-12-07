import { describe, expect, it } from "vitest";
import { pickGenerator } from "./models";

const m = { generate: "terra", strong: "sol", c2: "astra" };
describe("pickGenerator", () => {
  it("C2 → strongest generator", () => expect(pickGenerator("build_a_sentence", "C2", m)).toBe("astra"));
  it("MCQ reading below C2 → reasoning model", () => {
    expect(pickGenerator("read_daily_life", "C1", m)).toBe("sol");
    expect(pickGenerator("read_academic_passage", "B2", m)).toBe("sol");
  });
  it("other tasks → cheap generator", () => expect(pickGenerator("complete_the_words", "C1", m)).toBe("terra"));
  it("falls back when overrides are unset", () => expect(pickGenerator("read_daily_life", "C2", { generate: "terra" })).toBe("terra"));
});
