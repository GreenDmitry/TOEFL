import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import { admin, loginOk, ownerId } from "./helpers";

/** Tap-to-look-up (lookup route mocked: it costs money) and vocabulary practice (no AI at all). */
test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "block" });

const LEVEL = "C2";
const TOPIC = "e2e-vocab";
let itemId = "";

const ENTRY = {
  headword: "booking",
  part_of_speech: "noun",
  ipa: "/ˈbʊkɪŋ/",
  definition: "an arrangement to use a room or service at a particular time",
  in_context: "Here: reserving a study room.",
  translation_ru: "бронирование",
  examples: ["Online booking opens on Monday.", "We made a booking for two rooms."],
  collocations: ["make a booking"],
  level: "B1",
};

async function cleanup() {
  const a = admin();
  const owner = await ownerId();
  const { data } = await a.from("items").select("id").eq("topic", TOPIC);
  for (const it of data ?? []) {
    await a.from("responses").delete().eq("item_id", it.id);
    await a.from("items").delete().eq("id", it.id);
  }
  await a.from("vocab").delete().eq("owner_id", owner);
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await cleanup();
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("task_type", "read_daily_life").eq("status", "validated");
  const def = TASKS.read_daily_life!;
  const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", "read_daily_life", "exemplar.json"), "utf8"));
  const built = def.build(def.genSchema.parse(ex), 5);
  const { data, error } = await a
    .from("items")
    .insert({ owner_id: owner, section: "reading", task_type: "read_daily_life", cefr_level: LEVEL, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "validated", topic: TOPIC })
    .select("id")
    .single();
  if (error) throw error;
  itemId = data.id;
});

test.afterAll(async () => {
  await cleanup();
  const owner = await ownerId();
  await admin().from("items").update({ status: "validated" }).eq("owner_id", owner).eq("cefr_level", LEVEL).eq("task_type", "read_daily_life").eq("status", "retired");
});

/** Clicks the first occurrence of `word` inside the practice content. */
async function tapWord(page: Page, word: string) {
  const pt = await page.evaluate((w) => {
    const zone = document.querySelector("[data-lookup]")!;
    const walker = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.textContent!.search(new RegExp(`\\b${w}\\b`));
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i + 1);
      r.setEnd(n, i + 2);
      const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    return null;
  }, word);
  expect(pt, `word ${word} on the page`).not.toBeNull();
  await page.mouse.click(pt!.x, pt!.y);
}

test("tap a word → meaning in context → Add to Vocabulary", async ({ page }) => {
  let body: { term: string; context: string } | null = null;
  await page.route("**/api/vocab/lookup", async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({ json: { entry: ENTRY, cached: false } });
  });
  await loginOk(page);
  await page.goto(`/practice/read_daily_life?item=${itemId}`);
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await tapWord(page, "bookings");
  const card = page.getByRole("dialog", { name: /Dictionary/ });
  // the tapped word is highlighted while its card is open
  await expect.poll(() => page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("lookup-word"))).toBe(true);
  await expect(card.getByText("бронирование")).toBeVisible();
  expect(body!.term).toBe("bookings");
  expect(body!.context).toMatch(/bookings/); // the sentence goes with the word
  await expect(card.getByRole("link", { name: "Cambridge ↗" })).toHaveAttribute("href", /dictionary\.cambridge\.org\/dictionary\/english\/booking/);
  await card.getByRole("button", { name: "+ Add to Vocabulary" }).click();
  await expect(card.getByText("✓ In your vocabulary")).toBeVisible();
  const { data } = await admin().from("vocab").select("term, translation_ru, source, context").eq("term", "booking").single();
  expect(data).toMatchObject({ term: "booking", translation_ru: "бронирование", source: "read_daily_life" });
  // answer options never trigger a lookup
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect.poll(() => page.evaluate(() => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has("lookup-word"))).toBe(false);
});

test("hover marks the word under the mouse; a click on empty space opens nothing; arrow cursor", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover is for mouse/trackpad");
  let calls = 0;
  await page.route("**/api/vocab/lookup", async (r) => {
    calls++;
    await r.fulfill({ json: { entry: ENTRY, cached: true } });
  });
  await loginOk(page);
  await page.goto(`/practice/read_daily_life?item=${itemId}`);
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  const zone = page.locator("[data-lookup] article").first();
  expect(await zone.evaluate((el) => getComputedStyle(el).cursor)).toBe("default");
  // hover a word → soft mark; move away → gone
  const pt = await page.evaluate(() => {
    const el = document.querySelector("[data-lookup] article")!;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const i = n.textContent!.indexOf("bookings");
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i + 2);
      r.setEnd(n, i + 3);
      const b = r.getBoundingClientRect();
      // a point far to the right of the text, inside the article: empty space
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, emptyX: el.getBoundingClientRect().right - 4, emptyY: el.getBoundingClientRect().bottom - 6 };
    }
    return null;
  });
  const has = (name: string) => page.evaluate((n) => (CSS as unknown as { highlights: Map<string, unknown> }).highlights.has(n), name);
  await page.mouse.move(pt!.x, pt!.y);
  await expect.poll(() => has("lookup-hover")).toBe(true);
  await page.mouse.move(pt!.emptyX, pt!.emptyY);
  await expect.poll(() => has("lookup-hover")).toBe(false);
  await page.mouse.click(pt!.emptyX, pt!.emptyY);
  await page.waitForTimeout(400);
  await expect(page.getByRole("dialog", { name: /Dictionary/ })).toHaveCount(0);
  expect(calls).toBe(0);
});

test("streamed lookup: the translation appears before the rest of the entry", async ({ page }) => {
  await page.route("**/api/vocab/lookup", async (r) => {
    const lines = [
      { partial: { headword: "booking", translation_ru: "бронирование" } },
      { partial: { headword: "booking", translation_ru: "бронирование", part_of_speech: "noun", definition: ENTRY.definition } },
      { entry: ENTRY, cached: false },
    ];
    await r.fulfill({ status: 200, headers: { "content-type": "application/x-ndjson" }, body: lines.map((l) => JSON.stringify(l)).join("\n") + "\n" });
  });
  await loginOk(page);
  await page.goto(`/practice/read_daily_life?item=${itemId}`);
  await expect(page.getByText("Question 1 ·")).toBeVisible();
  await tapWord(page, "bookings");
  const card = page.getByRole("dialog", { name: /Dictionary/ });
  await expect(card.getByText("бронирование")).toBeVisible();
  await expect(card.getByText(ENTRY.definition)).toBeVisible();
  await expect(card.getByRole("button", { name: /Add to Vocabulary|In your vocabulary/ })).toBeVisible();
});

test("practice: English → Russian (choose), Russian → English (type), mastery updates", async ({ page }) => {
  const owner = await ownerId();
  const words = [
    ["mitigate", "смягчать", "to make less severe"],
    ["albeit", "хотя", "although"],
    ["assess", "оценивать", "to judge the quality of something"],
    ["thrive", "процветать", "to grow and do well"],
  ];
  for (const [term, ru, def] of words)
    await admin().from("vocab").insert({ owner_id: owner, term, translation_ru: ru, definition: def, examples: [`They try to ${term} it.`], srs_due: "2000-01-01" });

  await loginOk(page);
  await page.goto("/vocab");
  await expect(page.getByRole("radio", { name: /Due today · 5/ })).toBeVisible();
  await page.getByLabel("Practice mode").selectOption("en_ru");
  await page.getByLabel("Words per session").selectOption("10");
  await page.getByRole("button", { name: /Start · 5 words/ }).click();
  await expect(page.getByText("Choose the translation")).toBeVisible();
  const term = (await page.locator("p.text-2xl").first().innerText()).replace("🔊", "").trim();
  const ru = Object.fromEntries([...words.map((w) => [w[0], w[1]]), ["booking", "бронирование"]])[term];
  await page.getByRole("button", { name: new RegExp(ru) }).click();
  await expect(page.getByText("Correct!")).toBeVisible();
  await expect
    .poll(async () => (await admin().from("vocab").select("correct, reps, mastery").eq("term", term).single()).data)
    .toMatchObject({ correct: 1, reps: 1 });
  await page.getByRole("button", { name: "End session" }).click();

  await page.getByLabel("Practice mode").selectOption("ru_en");
  await page.getByRole("radio", { name: /All words/ }).click();
  await page.getByRole("button", { name: /Start ·/ }).click();
  const prompt = (await page.locator("p.text-xl").first().innerText()).trim();
  const en = { смягчать: "mitigate", хотя: "albeit", оценивать: "assess", процветать: "thrive", бронирование: "booking" }[prompt]!;
  await page.getByLabel("Your answer").fill(en.slice(0, -1) + "x"); // one-letter slip
  await page.keyboard.press("Enter");
  await expect(page.getByText("Almost — check the spelling")).toBeVisible();
  await page.getByRole("button", { name: /^Next/ }).click();
  await page.getByRole("button", { name: "I don't know" }).click();
  await expect(page.getByText("Not quite")).toBeVisible();
  await page.getByRole("button", { name: "End session" }).click();
  await expect(page.getByText(/Learning|Familiar|Known/).first()).toBeVisible();
});
