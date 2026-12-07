import { expect, test } from "@playwright/test";
import { loginOk } from "./helpers";

test.skip(({ isMobile }) => isMobile, "fill logic is viewport-independent");
// The service worker would fetch /api itself and bypass page.route mocks.
test.use({ serviceWorkers: "block" });

/** The Fill loop interleaves task types and never overfills a bucket (generation mocked). */
test("Fill all: round-robin across task types, stops exactly at target", async ({ page }) => {
  const target = 2;
  const types = ["complete_the_words", "write_email"];
  const levels = ["B2", "C1", "C2"];
  await page.route("**/api/admin/bank-status", (r) =>
    r.fulfill({
      json: {
        target,
        configured: true,
        rows: types.map((t) => ({
          taskType: t,
          label: t,
          section: "reading",
          levels: Object.fromEntries(levels.map((l) => [l, { validated: 0, rejected: 0 }])),
        })),
      },
    }),
  );
  const calls: string[] = [];
  await page.route("**/api/admin/generate-batch", async (r) => {
    const { taskType, level } = r.request().postDataJSON();
    calls.push(`${taskType}/${level}`);
    await new Promise((res) => setTimeout(res, 150 + Math.random() * 150));
    await r.fulfill({
      json: { status: "validated", taskType, targetLevel: level, level, topic: "x", costUsd: 0.01, ms: 100, issues: [] },
    });
  });
  await loginOk(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: /Fill all \(12 missing\)/ }).click();
  // the run is over when the Stop button disappears
  await expect(page.getByRole("button", { name: "Stop after current items" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop after current items" })).toBeHidden({ timeout: 20_000 });

  // exactly target per bucket — no overfill despite 4 parallel requests
  const per = new Map<string, number>();
  for (const c of calls) per.set(c, (per.get(c) ?? 0) + 1);
  expect(calls).toHaveLength(types.length * levels.length * target);
  for (const n of per.values()) expect(n).toBe(target);
  // interleaving: the first 6 requests already cover all 6 buckets
  expect(new Set(calls.slice(0, 6)).size).toBe(6);
});
