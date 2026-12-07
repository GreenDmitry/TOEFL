import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const BASE = {
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  OWNER_EMAIL: "Me@Example.com",
};

async function load(extra: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries({ ...BASE, ...extra })) process.env[k] = v;
  return import("./env");
}

describe("serverEnv", () => {
  it("falls back to UTC for an invalid time zone (e.g. pasted placeholder text)", async () => {
    const { serverEnv } = await load({ BUDGET_TIMEZONE: "your zone, e.g. Asia/Jerusalem or Europe/Zurich" });
    expect(serverEnv().BUDGET_TIMEZONE).toBe("UTC");
  });
  it("keeps a valid zone and normalises the owner email", async () => {
    const { serverEnv } = await load({ BUDGET_TIMEZONE: " Asia/Jerusalem " });
    expect(serverEnv().BUDGET_TIMEZONE).toBe("Asia/Jerusalem");
    expect(serverEnv().OWNER_EMAIL).toBe("me@example.com");
  });
  it("names the bad variable without echoing secrets", async () => {
    const { serverEnv } = await load({ NEXT_PUBLIC_SUPABASE_URL: "not a url", SUPABASE_SERVICE_ROLE_KEY: "s3cret" });
    expect(() => serverEnv()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(() => serverEnv()).not.toThrow(/s3cret/);
  });
});
