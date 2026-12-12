import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import type { CtwKey } from "../src/lib/bank/tasks/complete-the-words";
import type { McqKey } from "../src/lib/bank/tasks/mcq";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * Exams end to end with known fixture items (every real Reading item is
 * retired during the run): Adaptive routing to the harder module 2 after a
 * perfect module 1, Manual level, the "How it works" notes and the gap panel.
 */
test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "block" });
test.skip(({ isMobile }) => isMobile, "one project is enough for the long exam flow");

const TOPIC = "e2e-exam";
const READING = ["complete_the_words", "read_daily_life", "read_academic_passage"] as const;
const SEED = 5;
const keys: Record<string, unknown> = {};

async function cleanup() {
  const a = admin();
  const owner = await ownerId();
  const { data } = await a.from("items").select("id").eq("topic", TOPIC);
  const ids = (data ?? []).map((r) => r.id);
  if (ids.length) {
    const { data: rs } = await a.from("responses").select("attempt_id").in("item_id", ids);
    await a.from("responses").delete().in("item_id", ids);
    const att = [...new Set((rs ?? []).map((r) => r.attempt_id))];
    if (att.length) await a.from("attempts").delete().in("id", att);
    await a.from("items").delete().in("id", ids);
  }
  await a.from("exams").delete().eq("owner_id", owner);
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await cleanup();
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("section", "reading").eq("status", "validated").neq("topic", TOPIC);
  const counts: Record<string, number> = { complete_the_words: 1, read_daily_life: 3, read_academic_passage: 1 };
  for (const t of READING) {
    const def = TASKS[t]!;
    const built = def.build(def.genSchema.parse(JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"))), SEED);
    keys[t] = built.answer_key;
    for (const level of ["B2", "C1", "C2"] as const)
      for (let i = 0; i < counts[t] + (level === "C2" && t === "read_daily_life" ? 2 : 0); i++) {
        const { error } = await a.from("items").insert({
          owner_id: owner,
          section: "reading",
          task_type: t,
          cefr_level: level,
          difficulty: level === "B2" ? -200 : level === "C2" ? 200 : 0,
          content: built.content,
          answer_key: built.answer_key,
          explanation: built.explanation,
          status: "validated",
          topic: TOPIC,
        });
        if (error) throw error;
      }
  }
});

test.afterAll(async () => {
  await cleanup();
  await admin().from("items").update({ status: "validated" }).eq("owner_id", await ownerId()).eq("section", "reading").eq("status", "retired");
});

/** Answers the task on screen — correctly when `right`, else with "1"s — and submits. */
async function answerTask(page: Page, right: boolean) {
  const submit = page.getByRole("button", { name: "Submit & continue" });
  await expect(submit).toBeVisible();
  if (await page.getByText("Fill in the missing letters").isVisible()) {
    const k = keys.complete_the_words as CtwKey;
    await page.getByLabel(/^Blank 1:/).click();
    for (const b of k.blanks) await page.keyboard.type(right ? b.answer : "x");
  } else {
    const academic = await page.getByText("Question 4 ·").isVisible();
    const k = (academic ? keys.read_academic_passage : keys.read_daily_life) as McqKey;
    await page.getByText("Question 1 ·").click();
    for (const a of k.answers) await page.keyboard.press(String(right ? a + 1 : ((a + 1) % 4) + 1));
  }
  await submit.click();
}

test("How-it-works notes for both modes; Manual C2 one-task exam runs and reports", async ({ page }) => {
  await loginOk(page);
  await page.goto("/exams");
  await page.getByText("How the adaptive exam works").click();
  await expect(page.getByText(/At 60 % or more, module 2 is the HARDER version/)).toBeVisible();
  await page.getByRole("radio", { name: /Manual level/ }).click();
  await page.getByText("How a manual-level exam works").click();
  await expect(page.getByText(/an all-B2 exam reports at most band 4\.5/)).toBeVisible();

  await page.getByRole("radio", { name: "Task type" }).click();
  await page.getByLabel("Task type").selectOption("read_daily_life");
  await page.getByLabel("How many").selectOption("2");
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "C2" }).click();
  await page.getByText("Timed (section clocks").click(); // untimed
  await page.getByRole("button", { name: "Create exam" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Read in Daily Life · C2" });
  await expect(card).toBeVisible();
  // permanent number + hashtags from the content
  await expect(card.getByText(/^READ-\d{3}$/)).toBeVisible();
  for (const t of ["#reading", "#read-daily-life", "#c2", "#untimed"]) await expect(card.getByRole("button", { name: t, exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Start" }).click();
  await page.getByRole("button", { name: "Start Reading" }).click();
  await expect(page.getByText("Module 1 · 1/2")).toBeVisible();
  await answerTask(page, true);
  await expect(page.getByText("Module 1 · 2/2")).toBeVisible();
  await expect(page.getByText(/correct$/)).toHaveCount(0); // no feedback during the exam
  await answerTask(page, false);
  await expect(page).toHaveURL(/\/exams\/report/);
  await expect(page.getByText("Estimated band (sections taken)")).toBeVisible();
  await expect(page.getByText(/Manual C2: band table for hard tasks/)).toBeVisible();
  await expect(page.locator("li", { hasText: "Read in Daily Life" }).filter({ visible: true }).first()).toBeVisible();
});

test("Adaptive Reading: perfect module 1 → harder module 2; bands saved; dictionary off", async ({ page }) => {
  await loginOk(page);
  await page.goto("/exams");
  await page.getByRole("radio", { name: "Section" }).click();
  await page.getByLabel("Section", { exact: true }).selectOption("reading");
  await page.getByRole("button", { name: "Create exam" }).click();
  const card = page.getByRole("listitem").filter({ hasText: /^READ-\d{3}Reading · Adaptive/ });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Start" }).click();
  await expect(page.getByText(/5 tasks in module 1, then an adaptive module 2/)).toBeVisible();
  await page.getByRole("button", { name: "Start Reading" }).click();
  await expect(page.getByLabel("Time left")).toBeVisible();
  expect(await page.locator("[data-lookup]").count()).toBe(0);
  for (let i = 1; i <= 5; i++) {
    await expect(page.getByText(`Module 1 · ${i}/5`)).toBeVisible();
    await answerTask(page, true);
  }
  await expect(page.getByText("Module 2 · 1/5")).toBeVisible();
  const owner = await ownerId();
  const { data: att } = await admin().from("attempts").select("id, progress").eq("owner_id", owner).order("started_at", { ascending: false }).limit(1).single();
  expect((att!.progress as { routes: Record<string, string> }).routes.reading).toBe("harder");
  for (let i = 1; i <= 5; i++) await answerTask(page, i % 2 === 0);
  await expect(page).toHaveURL(/\/exams\/report/);
  await expect(page.getByText(/Module 2: harder \(C2\)/)).toBeVisible();
  await expect.poll(async () => (await admin().from("attempts").select("status, section_bands").eq("id", att!.id).single()).data).toMatchObject({
    status: "completed",
    section_bands: { reading: expect.any(Number) },
  });
});

test("not enough new tasks: the gap panel offers generate / seen / both", async ({ page }) => {
  await loginOk(page);
  await page.goto("/exams");
  await page.getByRole("radio", { name: "Task type" }).click();
  await page.getByLabel("Task type").selectOption("read_daily_life");
  await page.getByLabel("How many").selectOption("10");
  await page.getByRole("radio", { name: /Manual level/ }).click();
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "B2" }).click();
  await page.getByRole("button", { name: "Create exam" }).click();
  const panel = page.getByRole("region", { name: "Missing tasks" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: /Generate the \d+ missing · ≈ \$/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /seen/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Generate up to" })).toBeVisible();
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel).toHaveCount(0);
});

test("Fresh copy builds the same exam with new tasks; a retake adds a row to the comparison", async ({ page }) => {
  await loginOk(page);
  await page.goto("/exams");
  const first = page.getByRole("listitem").filter({ hasText: /^READ-\d{3}Read in Daily Life · C2 · [^·]*#reading#read-daily-life#c2#untimed(?!#fresh)/ }).first();
  await expect(first).toBeVisible();
  await first.getByRole("button", { name: "Fresh copy" }).click();
  // the bank has no unseen C2 tasks → the gap panel asks; take the free option
  await page.getByRole("button", { name: /Use exercises I've seen/ }).click();
  await expect(page.getByRole("button", { name: "Start Reading" })).toBeVisible(); // created and opened
  await page.goto("/exams");
  const copy = page.getByRole("listitem").filter({ hasText: "Read in Daily Life · C2 · fresh ·" }).filter({ visible: true });
  await expect(copy).toBeVisible();
  await expect(copy.getByRole("button", { name: "#fresh-copy" })).toBeVisible();
  // the copy gets the next READ number
  const codes = await page.getByText(/^READ-\d{3}$/).filter({ visible: true }).allTextContents();
  expect(new Set(codes).size).toBe(codes.length);
  // tag filter: only the fresh copies
  await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: /^#fresh-copy · \d+$/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Adaptive" }).filter({ visible: true })).toHaveCount(0);
  await page.getByRole("group", { name: "Filter by tag" }).getByRole("button", { name: /^All · / }).click();

  // retake the first exam → the report compares both attempts
  await first.getByRole("button", { name: "Retake" }).click();
  await page.getByRole("button", { name: "Start Reading" }).click();
  await answerTask(page, true);
  await answerTask(page, true);
  await expect(page).toHaveURL(/\/exams\/report/);
  const cmp = page.getByText("Your attempts at this exam");
  await expect(cmp).toBeVisible();
  await expect(page.locator("tbody tr").filter({ visible: true })).toHaveCount(2);
  await expect(page.getByText("· this one")).toBeVisible();
});

test("Diagnostic: rules note, short clocks; Dashboard shows today's plan and predictions", async ({ page }) => {
  await loginOk(page);
  await page.goto("/exams");
  await page.getByRole("radio", { name: "Diagnostic" }).click();
  await expect(page.getByText(/A short version of all four sections at C1: Reading ~12 min, Listening ~12 min, Writing ~10 min, Speaking ~8 min/)).toBeVisible();
  await expect(page.getByText("Difficulty", { exact: true })).toBeHidden();

  await page.goto("/");
  await expect(page.getByText("Today's plan")).toBeVisible();
  await expect(page.getByText(/min\/day/)).toBeVisible();
  await expect(page.locator("li", { hasText: "Reading" }).getByText(/≈ \d\.\d/).first()).toBeVisible(); // predicted band from practice / exams
});

test("partly failed generation: saved tasks count, the panel shows only what is still missing", async ({ page }) => {
  const a = admin();
  const owner = await ownerId();
  const def = TASKS.read_daily_life!;
  const built = def.build(def.genSchema.parse(JSON.parse(readFileSync(path.join(process.cwd(), "prompts", "read_daily_life", "exemplar.json"), "utf8"))), SEED);
  let ok = 0;
  await page.route("**/api/admin/generate-batch", async (r) => {
    await new Promise((res) => setTimeout(res, 1500));
    if (ok < 2) {
      ok++;
      const { data } = await a
        .from("items")
        .insert({ owner_id: owner, section: "reading", task_type: "read_daily_life", cefr_level: "B2", difficulty: -200, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "validated", topic: TOPIC })
        .select("id")
        .single();
      return r.fulfill({ json: { status: "validated", itemId: data!.id, costUsd: 0.01 } });
    }
    await r.fulfill({ json: { status: "rejected", costUsd: 0.01, issues: ["weak distractors"] } });
  });
  await loginOk(page);
  await page.goto("/exams");
  await page.getByRole("radio", { name: "Task type" }).click();
  await page.getByLabel("Task type").selectOption("read_daily_life");
  await page.getByLabel("How many").selectOption("8");
  await page.getByRole("radio", { name: /Manual level/ }).click();
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "B2" }).click();
  await page.getByRole("button", { name: "Create exam" }).click();
  const panel = page.getByRole("region", { name: "Missing tasks" });
  const head = await panel.getByText(/The bank has \d+ of 8/).textContent();
  const missing = Number(/(\d+) missing/.exec(head!)![1]);
  expect(missing).toBeGreaterThan(2);
  await panel.getByRole("button", { name: /Generate the \d+ missing/ }).click();
  await expect(page.getByText(/Generating \d+ tasks…/)).toBeVisible();

  // leaving and coming back shows the running generation, not the old gap
  await page.goto("/history");
  await page.goto("/exams");
  await expect(page.getByText(/Generating \d+ tasks…/).filter({ visible: true })).toBeVisible();

  await expect(page.getByText(/2 new tasks were added to the bank and will be used\. \d+ still missing/).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(`The bank has ${8 - missing + 2} of 8 tasks you haven't seen. ${missing - 2} missing:`).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`Generate the ${missing - 2} missing`) }).filter({ visible: true })).toBeVisible();
});

test("OpenAI spend limit: generation stops and says what to do", async ({ page }) => {
  await page.route("**/api/admin/generate-batch", (r) =>
    r.fulfill({
      status: 402,
      json: { error: "openai_quota_exceeded", message: "The OpenAI spend limit is reached — raise it at platform.openai.com (API keys → spend limit, or Billing), then try again." },
    }),
  );
  await loginOk(page);
  await page.goto("/exams");
  await page.getByRole("radio", { name: "Task type" }).click();
  await page.getByLabel("Task type").selectOption("read_daily_life");
  await page.getByLabel("How many").selectOption("10");
  await page.getByRole("radio", { name: /Manual level/ }).click();
  await page.getByRole("radiogroup", { name: "Level" }).getByRole("radio", { name: "B2" }).click();
  await page.getByRole("button", { name: "Create exam" }).click();
  await page.getByRole("region", { name: "Missing tasks" }).getByRole("button", { name: /Generate the \d+ missing/ }).click();
  await expect(page.getByText(/The OpenAI spend limit is reached/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/still missing \(generation stopped\)/).filter({ visible: true })).toBeVisible();
});
