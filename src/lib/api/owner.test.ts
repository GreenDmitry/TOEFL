import { describe, expect, it } from "vitest";
import { denialFromRpc, isOwnerEmail } from "./owner";

describe("isOwnerEmail", () => {
  it("matches case-insensitively and trims", () => {
    expect(isOwnerEmail(" Owner@Example.com", "owner@example.com")).toBe(true);
  });
  it("rejects others and empties", () => {
    expect(isOwnerEmail("other@example.com", "owner@example.com")).toBe(false);
    expect(isOwnerEmail(undefined, "owner@example.com")).toBe(false);
    expect(isOwnerEmail("owner@example.com", "")).toBe(false);
  });
});

describe("denialFromRpc", () => {
  it("allows", () => expect(denialFromRpc({ allowed: true })).toBeNull());
  it("maps budget", () =>
    expect(denialFromRpc({ allowed: false, reason: "budget_exceeded", spent_usd: 3.1, budget_usd: 3 })).toEqual({
      status: 429,
      error: "budget_exceeded",
      spentUsd: 3.1,
      budgetUsd: 3,
    }));
  it("maps rate limit", () =>
    expect(denialFromRpc({ allowed: false, reason: "rate_limited" })).toEqual({ status: 429, error: "rate_limited" }));
});
