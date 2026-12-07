import { describe, expect, it } from "vitest";
import { diffWords } from "./diff";

describe("diffWords", () => {
  it("marks replaced words", () => {
    const d = diffWords("I has a idea.", "I have an idea.");
    expect(d.filter((p) => p.type === "del").map((p) => p.text.trim())).toEqual(["has", "a"]);
    expect(d.filter((p) => p.type === "add").map((p) => p.text.trim())).toEqual(["have", "an"]);
  });
  it("reassembles both sides", () => {
    const a = "Dear Professor, I can not attend.";
    const b = "Dear Professor Smith, I cannot attend.";
    const d = diffWords(a, b);
    expect(d.filter((p) => p.type !== "add").map((p) => p.text).join("")).toBe(a);
    expect(d.filter((p) => p.type !== "del").map((p) => p.text).join("")).toBe(b);
  });
  it("identical text has no changes", () => expect(diffWords("same text", "same text")).toEqual([{ type: "same", text: "same text" }]));
});
