import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { providerError } from "./guard";

describe("providerError", () => {
  it("spend limit → 402 with an actionable message", () => {
    for (const code of ["api_key_spend_limit_exceeded", "insufficient_quota"]) {
      const r = providerError({ status: 429, code });
      expect(r?.status).toBe(402);
      expect(r?.body.error).toBe("openai_quota_exceeded");
      expect(r?.body.message).toMatch(/spend limit/);
    }
    expect(providerError({ status: 429, error: { code: "insufficient_quota" } })?.status).toBe(402);
  });
  it("rate limit and bad key", () => {
    expect(providerError({ status: 429, code: "rate_limit_exceeded" })?.body.error).toBe("openai_rate_limited");
    expect(providerError({ status: 401 })?.body.error).toBe("openai_auth_failed");
  });
  it("anything else stays an internal error", () => {
    expect(providerError(new Error("boom"))).toBeNull();
    expect(providerError(null)).toBeNull();
    expect(providerError({ status: 500 })).toBeNull();
  });
});
