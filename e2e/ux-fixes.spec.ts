import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * Background generation, pause/resume, History retake/delete and the
 * collapsible session panel. Three Read-in-Daily-Life fixtures at C2.
 */
test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "block" }); // let page.route() mocks see the requests

const LEVEL = "C2";
const T = "read_daily_life";
const TOPIC = "e2e-ux";
const ids: string[] = [];

async function cleanup() {
  const a = admin();
  const { data } = await a.from("items").select("id").eq("topic", TOPIC);
  const fx = (data ?? []).map((r) => r.id);
  if (fx.length) {
    const { data: rs } = await a.from("responses").select("attempt_id").in("item_id", fx);
    await a.from("responses").delete().in("item_id", fx);
    const att = [...new Set((rs ?? []).map((r) => r.attempt_id))];
    if (att.length) await a.from("attempts").delete().in("id", att);
    await a.from("items").delete().in("id", fx);
  }
  // paused sessions left by an interrupted run
  await a.from("attempts").delete().eq("status", "in_progress").contains("meta", { task_type: T, level: LEVEL });
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await cleanup();
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("task_type", T).eq("status", "validated");
  const def = TASKS[T]!;
  const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", T, "exemplar.json"), "utf8"));
  for (let i = 0; i < 3; i++) {
    const built = def.build(def.genSchema.parse(ex), 11 + i);
    const { data, error } = await a
      .from("items")
      .insert({ owner_id: owner, section: def.section, task_type: T, cefr_level: LEVEL, difficulty: 200, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "validated", topic: TOPIC })
      .select("id")
      .single();
    if (error) throw error;
    ids.push(data.id);
  }
});

test.afterAll(async () => {
  await cleanup();
  const owner = await ownerId();
  await admin().from("items").update({ status: "validated" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("task_type", T).eq("status", "retired");
});

async function start(page: Page, n: number) {
  await page.goto(`/practice/${T}`);
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill(String(n));
  await page.getByRole("button", { name: /^Start/ }).click();
}

/** Answers the current item (all "1") and checks it. */
async function answer(page: Page) {
  await page.getByText("Question 1 ·").click();
  await page.keyboard.press("1");
  await page.keyboard.press("1");
  await page.keyboard.press("1");
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText(/\/ 3 correct/)).toBeVisible();
}

test("leaving mid-session pauses it; Continue resumes at the next item", async ({ page }) => {
  await loginOk(page);
  await start(page, 3);
  await answer(page);
  await page.getByRole("button", { name: /^Next/ }).click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await expect.poll(async () => (await admin().from("attempts").select("progress").eq("status", "in_progress").contains("meta", { task_type: T })).data?.[0]?.progress?.index).toBe(1);

  await page.goto("/history");
  await expect(page.getByText("paused").first()).toBeVisible();
  await page.goto("/practice");
  await expect(page.getByText(/Continue: Read in Daily Life/)).toBeVisible();
  await page.goto(`/practice/${T}`);
  await expect(page.getByText("Paused session")).toBeVisible();
  await expect(page.getByText(`Item 2 of 3 · ${LEVEL}`)).toBeVisible();
  await page.getByRole("button", { name: "Continue where I left off" }).click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await answer(page);
  await page.getByRole("button", { name: /^Next/ }).click();
  await answer(page);
  await page.getByRole("button", { name: /^Finish/ }).click();
  await expect(page.getByText("Session complete")).toBeVisible();
  const { data } = await admin().from("attempts").select("status, meta").contains("meta", { task_type: T, level: LEVEL }).order("started_at", { ascending: false }).limit(1);
  expect(data?.[0]).toMatchObject({ status: "completed", meta: { items: 3 } });
});

test("session panel can be hidden and shown again (remembered)", async ({ page, isMobile }) => {
  test.skip(isMobile, "the side panel is desktop-only");
  await loginOk(page);
  await start(page, 1);
  await page.getByRole("button", { name: "Use a previous one (random)" }).click();
  await expect(page.getByText("New items left")).toBeVisible();
  await page.getByRole("button", { name: "Hide session panel" }).click();
  await expect(page.getByText("New items left")).toBeHidden();
  await page.reload();
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: /^Start/ }).click();
  // every fixture is used by now → reuse one
  await page.getByRole("button", { name: "Use a previous one (random)" }).click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await expect(page.getByText("New items left")).toBeHidden();
  await page.getByRole("button", { name: "Show session panel" }).click();
  await expect(page.getByText("New items left")).toBeVisible();
});

test("History: retake creates a new attempt, delete removes one", async ({ page }) => {
  await loginOk(page);
  const before = (await admin().from("attempts").select("id").contains("meta", { task_type: T, level: LEVEL, items: 3 }).order("started_at", { ascending: false })).data!;
  expect(before.length).toBeGreaterThan(0);
  const original = before[0].id;
  await page.goto("/history");
  // newest session with answers = the 3-item one from the first test
  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Retake" }) }).first();
  await row.getByRole("link", { name: "Retake" }).click();
  await expect(page).toHaveURL(/retake=/);
  for (let i = 0; i < 3; i++) {
    await answer(page);
    await page.getByRole("button", { name: i < 2 ? /^Next/ : /^Finish/ }).click();
  }
  await expect(page.getByText("Session complete")).toBeVisible();
  const { data: retakes } = await admin().from("attempts").select("id, status, meta").contains("meta", { retake_of: original });
  expect(retakes).toHaveLength(1);
  expect(retakes![0]).toMatchObject({ status: "completed", meta: { items: 3 } });
  const { data: orig } = await admin().from("attempts").select("meta").eq("id", original).single();
  expect(orig!.meta.retake_of).toBeUndefined();

  await page.goto("/history");
  const retakeRow = page.getByRole("listitem").filter({ has: page.getByText("retake", { exact: true }) }).first();
  await expect(retakeRow).toBeVisible();
  await retakeRow.getByRole("button", { name: "Delete this session" }).click();
  await retakeRow.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ has: page.getByText("retake", { exact: true }) })).toHaveCount(0);
  await expect.poll(async () => (await admin().from("attempts").select("id").eq("id", retakes![0].id)).data?.length).toBe(0);
});

test("generating 3 exercises: runs in the background, all 3 are served", async ({ page }) => {
  await loginOk(page);
  // Mocked generator: each call "creates" one of the fixtures after a delay.
  let n = 0;
  await page.route("**/api/admin/generate-batch", async (r) => {
    const id = ids[n++ % ids.length];
    await new Promise((res) => setTimeout(res, 1500));
    await r.fulfill({ json: { status: "validated", itemId: id, costUsd: 0.01 } });
  });
  await page.goto("/practice");
  await page.getByRole("button", { name: "Generate new exercise" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().selectOption(T);
  await dialog.getByRole("radio", { name: LEVEL }).click();
  await dialog.getByLabel("How many exercises").selectOption("3");
  await dialog.getByRole("button", { name: "Generate" }).click();
  // leave the page: generation keeps going and the tray reports it
  await dialog.getByRole("button", { name: "Hide" }).click();
  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page.getByRole("button", { name: /Generating \d…/ })).toBeVisible();
  await expect(page.getByText("Your new exercise is ready")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "3 ready" })).toBeVisible({ timeout: 15_000 });
  expect(n).toBe(3);

  // opening a generated exercise from the tray serves it
  await page.getByRole("button", { name: "3 ready" }).click();
  await page.getByRole("link", { name: "Open" }).first().click();
  await expect(page).toHaveURL(/item=/);
  await expect(page.getByText("Question 1 ·")).toBeVisible();
});

test("app sent to the background mid-generation: the job waits for the server instead of failing", async ({ page }) => {
  const a = admin();
  const owner = await ownerId();
  const def = TASKS[T]!;
  const built = def.build(def.genSchema.parse(JSON.parse(readFileSync(path.join(process.cwd(), "prompts", T, "exemplar.json"), "utf8"))), 99);
  let calls = 0;
  const made: string[] = [];
  // the connection drops (iOS suspends the app) — but the server finishes and saves the item
  await page.route("**/api/admin/generate-batch", async (r) => {
    calls++;
    await r.abort("connectionfailed");
    await new Promise((res) => setTimeout(res, 2000));
    const { data } = await a
      .from("items")
      .insert({ owner_id: owner, section: def.section, task_type: T, cefr_level: LEVEL, difficulty: 200, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "validated", topic: TOPIC })
      .select("id")
      .single();
    made.push(data!.id);
  });
  await loginOk(page);
  await page.goto("/practice");
  await page.getByRole("button", { name: "Generate new exercise" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().selectOption(T);
  await dialog.getByRole("radio", { name: LEVEL }).click();
  await dialog.getByLabel("How many exercises").selectOption("1");
  await dialog.getByRole("button", { name: "Generate" }).click();
  await dialog.getByRole("button", { name: "Hide" }).click();
  await expect(page.getByText("Your new exercise is ready")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Network error/)).toHaveCount(0);
  expect(calls).toBe(1); // picked up from the bank, not generated (and paid for) twice
  // keep the fixture set at 3 for the tests that follow
  await a.from("items").delete().in("id", made);
});

test("dialog with 3 exercises opens the session sized 3 and serves each batch item", async ({ page }) => {
  await loginOk(page);
  let n = 0;
  await page.route("**/api/admin/generate-batch", async (r) => {
    const id = ids[n++ % ids.length];
    await new Promise((res) => setTimeout(res, 800 * n));
    await r.fulfill({ json: { status: "validated", itemId: id, costUsd: 0.01 } });
  });
  await page.goto("/practice");
  await page.getByRole("button", { name: "Generate new exercise" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().selectOption(T);
  await dialog.getByRole("radio", { name: LEVEL }).click();
  await dialog.getByLabel("How many exercises").selectOption("3");
  await dialog.getByRole("button", { name: "Generate" }).click();
  await expect(page).toHaveURL(/batch=.*n=3/, { timeout: 15_000 });
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText("Question 1 ·")).toBeVisible({ timeout: 15_000 });
    await answer(page);
    await page.getByRole("button", { name: i < 2 ? /^Next/ : /^Finish/ }).click();
  }
  await expect(page.getByText("Session complete")).toBeVisible();
  const { data: att } = await admin().from("attempts").select("id, meta").contains("meta", { task_type: T, level: LEVEL }).order("started_at", { ascending: false }).limit(1);
  expect(att![0].meta.items).toBe(3);
  const { data: rs } = await admin().from("responses").select("item_id").eq("attempt_id", att![0].id);
  expect(new Set(rs!.map((r) => r.item_id)).size).toBe(3);
});

test("a rejected draft is retried once automatically", async ({ page }) => {
  await loginOk(page);
  let n = 0;
  await page.route("**/api/admin/generate-batch", async (r) => {
    n++;
    await r.fulfill({ json: n === 1 ? { status: "rejected", costUsd: 0.02 } : { status: "validated", itemId: ids[0], costUsd: 0.02 } });
  });
  await page.goto("/practice");
  await page.getByRole("button", { name: "Generate new exercise" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().selectOption(T);
  await dialog.getByRole("radio", { name: LEVEL }).click();
  await dialog.getByRole("button", { name: "Generate" }).click();
  await expect(page).toHaveURL(/item=/, { timeout: 15_000 });
  expect(n).toBe(2);
});

test("task guide expands and stays open; End session → save as draft or discard", async ({ page }) => {
  await loginOk(page);
  await start(page, 2);
  const reuse = page.getByRole("button", { name: "Use a previous one (random)" });
  await expect(page.getByText("Question 1 ·").or(reuse)).toBeVisible();
  if (await reuse.isVisible()) await reuse.click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await page.getByText("About this task").click();
  await expect(page.getByText(/everyday text — a notice/)).toBeVisible();
  await answer(page);
  await page.getByRole("button", { name: /^Next/ }).click();

  // save as draft → back to Practice with a Continue card
  const endBtn = page.getByRole("button", { name: /^End( session…)?$/ }).filter({ visible: true }).first();
  await endBtn.click();
  await expect(page.getByText("You've answered 1 exercise so far.")).toBeVisible();
  await page.getByRole("button", { name: /Save as draft/ }).click();
  await expect(page).toHaveURL(/\/practice$/);
  const mine = page.getByRole("link", { name: /Continue: Read in Daily Life.*item 2 of 2/ });
  await expect(mine).toBeVisible();
  const { data: paused } = await admin()
    .from("attempts")
    .select("id")
    .eq("status", "in_progress")
    .contains("meta", { task_type: T, level: LEVEL })
    .order("started_at", { ascending: false })
    .limit(1);
  expect(paused?.length).toBe(1);

  // the guide is remembered as open; discard deletes the session
  await mine.click();
  await expect(page.getByText(/everyday text — a notice/)).toBeVisible();
  await page.getByRole("button", { name: /^End( session…)?$/ }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: /^Discard/ }).click();
  await expect(page).toHaveURL(/\/practice$/);
  await expect.poll(async () => (await admin().from("attempts").select("id").eq("id", paused![0].id)).data?.length).toBe(0);
});

test("session deleted while it is open (e.g. in History): the answer is saved in a new session", async ({ page }) => {
  await loginOk(page);
  await start(page, 2);
  const reuse = page.getByRole("button", { name: "Use a previous one (random)" });
  await expect(page.getByText("Question 1 ·").or(reuse)).toBeVisible();
  if (await reuse.isVisible()) await reuse.click();
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  const a = admin();
  const { data: open } = await a.from("attempts").select("id").eq("status", "in_progress").contains("meta", { task_type: T, level: LEVEL }).order("started_at", { ascending: false }).limit(1);
  await a.from("attempts").delete().eq("id", open![0].id);

  await answer(page);
  await expect(page.getByText("This session had been deleted, so your answer was saved in a new session.")).toBeVisible();
  await expect(page.getByText(/foreign key/)).toHaveCount(0);
  const { data: fresh } = await a.from("attempts").select("id, meta").contains("meta", { task_type: T }).neq("id", open![0].id).order("started_at", { ascending: false }).limit(1);
  expect(fresh?.length).toBe(1);
  const { data: rs } = await a.from("responses").select("id").eq("attempt_id", fresh![0].id);
  expect(rs?.length).toBe(1);
  // tidy up for other tests
  await a.from("responses").delete().eq("attempt_id", fresh![0].id);
  await a.from("attempts").delete().eq("id", fresh![0].id);
});
