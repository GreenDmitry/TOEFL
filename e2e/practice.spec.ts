import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import type { CtwKey } from "../src/lib/bank/tasks/complete-the-words";
import type { McqKey } from "../src/lib/bank/tasks/mcq";
import type { BasContent, BasKey } from "../src/lib/bank/tasks/build-a-sentence";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * Practice flows against deterministic items built from the original
 * exemplars (level C2, topic "e2e"), so every expected answer is known.
 */
test.describe.configure({ mode: "serial" });

const LEVEL = "C2";
const ids: Record<string, string> = {};

/** responses reference items (on delete restrict), so remove them first; error_log cascades. */
async function deleteFixtures() {
  const a = admin();
  const { data } = await a.from("items").select("id").eq("topic", "e2e");
  const fixtureIds = (data ?? []).map((r) => r.id);
  if (fixtureIds.length) {
    await a.from("responses").delete().in("item_id", fixtureIds);
    await a.from("items").delete().in("id", fixtureIds);
  }
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await deleteFixtures();
  // Hide real C2 items during the run so the session picks the fixtures.
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("status", "validated").neq("topic", "e2e");
  for (const t of Object.keys(TASKS)) {
    const def = TASKS[t as keyof typeof TASKS]!;
    const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"));
    const built = def.build(def.genSchema.parse(ex), 7);
    const { data, error } = await a
      .from("items")
      .insert({
        owner_id: owner,
        section: def.section,
        task_type: t,
        cefr_level: LEVEL,
        difficulty: 200,
        content: built.content,
        answer_key: built.answer_key,
        explanation: built.explanation,
        status: "validated",
        topic: "e2e",
      })
      .select("id")
      .single();
    if (error) throw error;
    ids[t] = data.id;
  }
});

test.afterAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await deleteFixtures();
  await a.from("items").update({ status: "validated" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("status", "retired");
});

async function startSession(page: Page, taskType: string) {
  await loginOk(page);
  await page.goto(`/practice/${taskType}`);
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
}

async function item(taskType: string) {
  const { data } = await admin().from("items").select("content, answer_key").eq("id", ids[taskType]).single();
  return data!;
}

test("hub lists every section's task types, Speaking included", async ({ page }) => {
  await loginOk(page);
  await page.goto("/practice");
  await expect(page.getByRole("link", { name: /Complete the Words/ }).last()).toBeVisible(); // .last(): skip "Continue: …" banners
  await expect(page.getByRole("link", { name: /Listen and Repeat/ }).last()).toBeVisible();
  await expect(page.getByRole("link", { name: /Take an Interview/ }).last()).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate new exercise" }).first()).toBeVisible();
});

test("Complete the Words: type answers, auto-advance, all correct, saved to DB", async ({ page }) => {
  await startSession(page, "complete_the_words");
  const key = (await item("complete_the_words")).answer_key as CtwKey;
  await page.getByLabel(/^Blank 1:/).click();
  // typing a full answer moves focus to the next blank automatically
  for (const b of key.blanks) await page.keyboard.type(b.answer.slice(0, 1).toUpperCase() + b.answer.slice(1)); // case-insensitive
  await page.keyboard.press("Enter");
  await expect(page.getByText("10 / 10 correct")).toBeVisible();
  await page.getByRole("button", { name: /Finish/ }).click();
  await expect(page.getByText("Session complete")).toBeVisible();
  const { data } = await admin().from("responses").select("is_correct, scores").eq("item_id", ids.complete_the_words);
  expect(data?.at(-1)).toMatchObject({ is_correct: true, scores: { correct: 10, total: 10 } });
});

test("MCQ: keyboard 1–4 + Enter, a wrong answer is explained and logged", async ({ page }) => {
  await startSession(page, "read_daily_life");
  const { answer_key } = await item("read_daily_life");
  const key = answer_key as McqKey;
  // Q1 right, Q2 wrong, Q3 right — via keyboard
  await page.getByText("Question 1 ·").click(); // focus Q1 without picking an option
  await page.keyboard.press(String(key.answers[0] + 1));
  await page.keyboard.press(String(((key.answers[1] + 1) % 4) + 1));
  await page.keyboard.press(String(key.answers[2] + 1));
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText("2 / 3 correct")).toBeVisible();
  await expect(page.getByText("Incorrect.").first()).toBeVisible();
  await expect(page.getByText(/^Your choice:/)).toBeVisible();
  // saving happens in the background right after feedback appears
  await expect
    .poll(async () => {
      const { data: errs } = await admin()
        .from("error_log")
        .select("error_category, responses!inner(item_id)")
        .eq("responses.item_id", ids.read_daily_life);
      return errs?.map((e) => e.error_category) ?? [];
    })
    .toContain("inference");
});

test("Build a Sentence: tap tiles in order (distractor left out) → correct", async ({ page }) => {
  await startSession(page, "build_a_sentence");
  const it = await item("build_a_sentence");
  const content = it.content as BasContent;
  const key = it.answer_key as BasKey;
  const tileText = (id: number) => content.tiles.find((t) => t.id === id)!.text;
  for (const id of key.order) await page.getByRole("button", { name: tileText(id), exact: true }).first().click();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Correct", { exact: true })).toBeVisible();
  await expect(page.getByText(/Extra tile not needed/)).toBeVisible();
});

test("Writing: word count, draft survives reload, scoring view renders", async ({ page }) => {
  // Scoring is mocked here (costs money); the real pipeline is checked by scripts/score-consistency.
  await page.route("**/api/writing/score", (r) =>
    r.fulfill({
      json: {
        band: 4.5,
        runs: [4.5, 5],
        subscores: { task_fulfilment: 5, development: 4, organization: 4.5, grammar: 4, vocabulary: 4.5, register: 5 },
        summary: "Covers all points with some errors.",
        strengths: ["Clear request"],
        improvements: ["Use more precise linking words"],
        errors: [{ quote: "I can not", category: "spelling", correction: "I cannot", explanation: "One word." }],
        corrected: "Dear Professor Lindqvist, I cannot attend the presentation next week.",
        model_answer: "Dear Professor Lindqvist, …",
        word_count: 12,
      },
    }),
  );
  await startSession(page, "write_email");
  const text = "Dear Professor Lindqvist, I can not attend the presentation next week.";
  await page.getByLabel("Your response").fill(text);
  await expect(page.getByText("11 words")).toBeVisible();
  await page.waitForTimeout(1200); // draft autosave
  await page.reload();
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByLabel("Your response")).toHaveValue(text);
  await page.getByRole("button", { name: "Submit for scoring" }).click();
  await expect(page.getByText("Estimated band")).toBeVisible();
  await expect(page.getByText("4.5", { exact: true }).first()).toBeVisible();
  await expect(page.locator("del", { hasText: "can not" })).toBeVisible();
  await expect(page.locator("ins", { hasText: "cannot" })).toBeVisible();
  await page.getByRole("tab", { name: "Band-6 model answer" }).click();
  await expect(page.getByText("Dear Professor Lindqvist, …")).toBeVisible();
});

test("History lists the sessions and opens one with answers + explanations", async ({ page }) => {
  await loginOk(page);
  await page.goto("/history");
  const row = page.getByRole("link", { name: /Read in Daily Life/ }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText("2/3");
  await row.click();
  await expect(page).toHaveURL(/\/history\/view\?id=/);
  await expect(page.getByText("Library Study Rooms: New Booking Rules")).toBeVisible();
  await expect(page.getByText(/^✗ /).first()).toBeVisible(); // the wrong pick is marked
  await expect(page.getByText(/^✓ /).first()).toBeVisible(); // the key is marked
});

test("Weak spots ranks the logged categories and links to a drill", async ({ page }) => {
  await loginOk(page);
  await page.goto("/weak-spots");
  const row = page.getByRole("listitem").filter({ hasText: "Inference" });
  await expect(row).toBeVisible();
  await row.getByRole("link", { name: "Practise" }).click();
  await expect(page).toHaveURL(/\/practice\/read_daily_life\?focus=inference/);
  await expect(page.getByText("Targeted drill: Inference")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("Top weak spots")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Inference" })).toBeVisible();
});

test("Focus mode: only items that train the weak spot; otherwise a focused generation", async ({ page }) => {
  // The C2 fixture paragraph has 3 collocation blanks (relevant) and 1 morphology blank (not enough).
  // Mistake review: a focused drill offers an item answered wrongly last time, never one solved correctly.
  const owner = await ownerId();
  // Categories come from the reviewer in real items; pin them for the fixture.
  const cats = ["collocation", "collocation", "vocabulary", "function_word", "function_word", "morphology", "collocation", "function_word", "function_word", "vocabulary"];
  await admin()
    .from("items")
    .update({ explanation: { blanks: cats.map((category, id) => ({ id, category, note: "" })) } })
    .eq("id", ids.complete_the_words);
  const { data: att } = await admin().from("attempts").select("id").eq("owner_id", owner).limit(1).single();
  const { error } = await admin()
    .from("responses")
    .insert({ owner_id: owner, attempt_id: att!.id, item_id: ids.complete_the_words, is_correct: false, scores: {} });
  expect(error).toBeNull();
  await loginOk(page);
  await page.goto("/practice/complete_the_words?focus=ctw_collocation");
  await expect(page.getByText("Targeted drill: Collocations")).toBeVisible();
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Fill in the missing letters")).toBeVisible();

  let body: Record<string, unknown> | null = null;
  await page.route("**/api/admin/generate-batch", async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({ status: 429, json: { status: 429, error: "budget_exceeded", spentUsd: 1, budgetUsd: 1 } });
  });
  await page.goto("/practice/complete_the_words?focus=ctw_morphology");
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText(/You've done every C2 item for “Word formation”/)).toBeVisible();
  await page.getByRole("button", { name: "Yes, generate a word formation exercise" }).click();
  await expect.poll(() => body).toMatchObject({ taskType: "complete_the_words", level: LEVEL, focus: "ctw_morphology" });
});

test("Generate on demand: section dialog → validated item opens immediately", async ({ page }) => {
  let body: Record<string, unknown> | null = null;
  await page.route("**/api/admin/generate-batch", async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({ json: { status: "validated", itemId: ids.complete_the_words, costUsd: 0.03, taskType: "complete_the_words", targetLevel: LEVEL, level: LEVEL, topic: "volcanoes", ms: 1, issues: [] } });
  });
  await loginOk(page);
  await page.goto("/practice");
  await page.getByRole("button", { name: "Generate new exercise" }).first().click(); // Reading
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Generate a new exercise")).toBeVisible();
  await dialog.getByLabel("Task type").selectOption("complete_the_words");
  await dialog.getByRole("radio", { name: LEVEL }).click();
  await dialog.getByLabel(/Topic/).fill("volcanoes");
  await dialog.getByRole("button", { name: "Generate" }).click();
  await expect(page).toHaveURL(/\/practice\/complete_the_words\?item=/);
  await expect(page.getByText("Fill in the missing letters", { exact: true })).toBeVisible();
  expect(body).toMatchObject({ taskType: "complete_the_words", level: LEVEL, topic: "volcanoes", force: true });
});

test("No untouched items left: ask, then reuse a used one at random", async ({ page }) => {
  // The C2 Complete the Words fixture has been answered in earlier tests → nothing untouched.
  await loginOk(page);
  await page.goto("/practice/complete_the_words");
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText(/You've done every C2 exercise of this type/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, generate a new one" })).toBeVisible();
  await page.getByRole("button", { name: "Use a previous one (random)" }).click();
  await expect(page.getByText("Fill in the missing letters", { exact: true })).toBeVisible();
});
