import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import { admin, loginOk, ownerId } from "./helpers";

/** Adaptive difficulty (Elo): estimates from History, Auto level, updates after each answer. */
test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "block" });

const T = "read_daily_life";
const TOPIC = "e2e-adapt";
const ids: string[] = [];

async function cleanup() {
  const a = admin();
  const { data } = await a.from("items").select("id").eq("topic", TOPIC);
  for (const it of data ?? []) {
    await a.from("responses").delete().eq("item_id", it.id);
    await a.from("items").delete().eq("id", it.id);
  }
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await cleanup();
  const def = TASKS[T]!;
  const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", T, "exemplar.json"), "utf8"));
  // three C2 items right at the Auto target for a strong learner (ability 300 → target ≈ 153)
  for (const d of [151, 153, 155]) {
    const built = def.build(def.genSchema.parse(ex), d);
    const { data, error } = await a
      .from("items")
      .insert({ owner_id: owner, section: "reading", task_type: T, cefr_level: "C2", difficulty: d, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "validated", topic: TOPIC })
      .select("id")
      .single();
    if (error) throw error;
    ids.push(data.id);
  }
});

test.afterAll(async () => {
  await cleanup();
  await admin().from("skill_estimates").delete().eq("owner_id", await ownerId());
});

test("estimates are built from History and shown on the Practice hub", async ({ page }) => {
  const owner = await ownerId();
  await admin().from("skill_estimates").delete().eq("owner_id", owner);
  await loginOk(page);
  await page.goto("/practice");
  await expect.poll(async () => (await admin().from("skill_estimates").select("task_type").eq("owner_id", owner)).data?.length ?? 0).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator("text=/^≈ (B2|C1|C2)$/").first()).toBeVisible();
});

test("Auto is preselected when calibrated, serves items near the target, and answers update the estimate", async ({ page }) => {
  const owner = await ownerId();
  await admin().from("skill_estimates").upsert({ owner_id: owner, task_type: T, ability: 300, uncertainty: 90, n: 12 });
  await loginOk(page);
  await page.goto(`/practice/${T}`);
  await expect(page.getByRole("radio", { name: "Auto" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/Your level here ≈ C2/)).toBeVisible();
  await expect(page.getByText(/Auto serves C2 items/)).toBeVisible();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  // the served item is one of the target-difficulty fixtures
  const { data: att } = await admin().from("attempts").select("id, progress, meta").eq("owner_id", owner).order("started_at", { ascending: false }).limit(1).single();
  expect(ids).toContain((att!.progress as { current_item_id: string }).current_item_id);
  expect(att!.meta).toMatchObject({ auto: true });

  await page.getByText("Question 1 ·").click();
  for (const k of ["1", "1", "1"]) await page.keyboard.press(k);
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText(/\/ 3 correct/)).toBeVisible();
  await expect
    .poll(async () => (await admin().from("skill_estimates").select("n").eq("owner_id", owner).eq("task_type", T).single()).data?.n)
    .toBe(13);
  const served = (att!.progress as { current_item_id: string }).current_item_id;
  const { data: it } = await admin().from("items").select("difficulty").eq("id", served).single();
  expect([151, 153, 155]).not.toContain(Number(it!.difficulty)); // the item's rating moved too
});
