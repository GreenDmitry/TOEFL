import { describe, expect, it } from "vitest";
import { cleanEnv } from "./env-clean";

describe("cleanEnv", () => {
  it.each([
    [" https://x.supabase.co\n", "https://x.supabase.co"],
    ['"me@example.com"', "me@example.com"],
    ["'  v  '", "v"],
    ["   ", undefined],
    [undefined, undefined],
    ['a"b', 'a"b'],
  ])("%j → %j", (input, out) => expect(cleanEnv(input)).toBe(out));
});
