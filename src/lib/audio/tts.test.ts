import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { castVoices, PREMIUM_VOICES, styleFor } from "./tts";

describe("castVoices", () => {
  it("gives two speakers different voices, deterministically", () => {
    const plan = { speakers: [{ role: "Student", kind: "student" as const }, { role: "Staff", kind: "staff" as const }], segments: [] };
    for (let seed = 0; seed < 50; seed++) {
      const v = castVoices(plan, seed);
      expect(v[0]).not.toBe(v[1]);
      expect(castVoices(plan, seed)).toEqual(v);
    }
  });
  it("lecturers get a premium voice", () => {
    const plan = { speakers: [{ role: "Professor", kind: "professor" as const }], segments: [] };
    for (let seed = 0; seed < 20; seed++) expect(PREMIUM_VOICES).toContain(castVoices(plan, seed)[0]);
  });
  it("varies voices across items", () => {
    const plan = { speakers: [{ role: "Student", kind: "student" as const }], segments: [] };
    expect(new Set(Array.from({ length: 30 }, (_, s) => castVoices(plan, s)[0])).size).toBeGreaterThan(3);
  });
});

describe("styleFor", () => {
  it("adapts pace to the level and forbids changing words", () => {
    expect(styleFor("professor", "B2")).toMatch(/slower/);
    expect(styleFor("student", "C2")).toMatch(/brisk/);
    expect(styleFor("staff", "C1")).toMatch(/Do not add or change any words/);
  });
});
