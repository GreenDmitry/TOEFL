import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { clampCap, validatorModelsFor } from "./settings";

describe("clampCap", () => {
  it("uses the in-app value within the ceiling", () => expect(clampCap("5", 3, 10)).toBe(5));
  it("never exceeds the env ceiling", () => expect(clampCap(1000, 3, 10)).toBe(10));
  it("falls back to the default for null/garbage", () => {
    expect(clampCap(null, 3, 10)).toBe(3);
    expect(clampCap("abc", 3, 10)).toBe(3);
  });
  it("allows 0 (pause all paid calls) but not negatives", () => {
    expect(clampCap(0, 3, 10)).toBe(0);
    expect(clampCap(-5, 3, 10)).toBe(0);
  });
});

describe("validatorModelsFor", () => {
  it("primary → the cheap validator", () => expect(validatorModelsFor("primary", "sol", "astra")).toEqual(["sol"]));
  it("strong → the scoring model", () => expect(validatorModelsFor("strong", "sol", "astra")).toEqual(["astra"]));
  it("both → strong first, then primary", () => expect(validatorModelsFor("both", "sol", "astra")).toEqual(["astra", "sol"]));
  it("degrades gracefully without a strong model", () => expect(validatorModelsFor("both", "sol", undefined)).toEqual(["sol"]));
});
