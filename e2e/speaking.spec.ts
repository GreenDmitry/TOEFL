import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * Speaking with Chromium's fake microphone (a test tone). Azure assessment is
 * replaced by window.__speechMock and interview rating by a mocked route; the
 * live Azure/OpenAI paths are covered by scripts (they cost money).
 */
test.describe.configure({ mode: "serial" });
test.use({
  serviceWorkers: "block",
  permissions: ["microphone"],
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  },
});

const LEVEL = "C2";
const TOPIC = "e2e-speak";
const ids: Record<string, string> = {};
const clip = readFileSync("test-fixtures/short.mp3");

async function cleanup() {
  const a = admin();
  const { data } = await a.from("items").select("id, audio_paths").eq("topic", TOPIC);
  for (const it of data ?? []) {
    await a.from("responses").delete().eq("item_id", it.id);
    if (it.audio_paths?.length) await a.storage.from("audio").remove(it.audio_paths);
    await a.from("items").delete().eq("id", it.id);
  }
}

test.beforeAll(async () => {
  const a = admin();
  const owner = await ownerId();
  await cleanup();
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("section", "speaking").eq("cefr_level", LEVEL).eq("status", "validated");
  for (const t of ["listen_and_repeat", "take_an_interview"] as const) {
    const def = TASKS[t]!;
    const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"));
    const built = def.build(def.genSchema.parse(ex), 3);
    const { data, error } = await a
      .from("items")
      .insert({ owner_id: owner, section: "speaking", task_type: t, cefr_level: LEVEL, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "draft", topic: TOPIC })
      .select("id")
      .single();
    if (error) throw error;
    const plan = def.audio!(built);
    const audio = [];
    for (const [i, seg] of plan.segments.entries()) {
      const p = `${owner}/items/${data.id}/${String(i).padStart(2, "0")}.mp3`;
      const up = await a.storage.from("audio").upload(p, clip, { contentType: "audio/mpeg", upsert: true });
      if (up.error) throw up.error;
      audio.push({ path: p, duration_sec: 1, voice: "test", pause_after_sec: seg.pauseAfterSec });
    }
    await a.from("items").update({ status: "validated", content: { ...(built.content as object), audio }, audio_paths: audio.map((x) => x.path) }).eq("id", data.id);
    ids[t] = data.id;
  }
});

test.afterAll(async () => {
  await cleanup();
  const owner = await ownerId();
  const { data: recs } = await admin().storage.from("audio").list(`${owner}/responses`, { limit: 1000 });
  for (const d of recs ?? []) {
    const { data: files } = await admin().storage.from("audio").list(`${owner}/responses/${d.name}`);
    if (files?.length) await admin().storage.from("audio").remove(files.map((f) => `${owner}/responses/${d.name}/${f.name}`));
  }
  await admin().from("items").update({ status: "validated" }).eq("owner_id", owner).eq("section", "speaking").eq("status", "retired");
});

/** Fake Azure: a perfect repeat for even sentences, an omitted word for odd ones; interview answers get a transcript. */
async function mockSpeech(page: Page) {
  await page.addInitScript(() => {
    let n = 0;
    (window as unknown as { __speechMock: unknown }).__speechMock = (reference: string | null, seconds: number) => {
      const text = reference ?? "I usually watch short videos and then take notes because it helps me remember";
      const odd = n++ % 2 === 1 && !!reference;
      const words = text.split(/\s+/).map((w, i) => ({
        word: w.replace(/[^\w']/g, ""),
        accuracy: odd && i === 1 ? 0 : 95,
        error: odd && i === 1 ? "Omission" : "None",
        offsetSec: i * 0.4,
        durationSec: 0.35,
      }));
      return { text, scores: { accuracy: odd ? 80 : 96, fluency: 92, prosody: 88, completeness: odd ? 85 : 100, pron: 90 }, words, durationSec: seconds };
    };
  });
}

async function start(page: Page, t: string) {
  await loginOk(page);
  await page.goto(`/practice/${t}`);
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: /^Start/ }).click();
}

test("Listen and Repeat: 7 sentences, tone, record, word-level result, band saved, recordings uploaded", async ({ page }) => {
  await mockSpeech(page);
  await start(page, "listen_and_repeat");
  await expect(page.getByText("You'll hear 7 sentences")).toBeVisible();
  await page.getByRole("button", { name: /^Start/ }).click();
  for (let i = 1; i <= 7; i++) {
    await expect(page.getByText(`Sentence ${i} of 7`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Speak now")).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(600); // a little "speech" from the fake microphone
    await page.getByRole("button", { name: "Done" }).click();
  }
  await expect(page.getByText("Estimated band")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("li .line-through", { hasText: "stay" })).toBeVisible(); // sentence 2: the omitted word is marked
  await expect
    .poll(async () => {
      const { data } = await admin().from("responses").select("scores, user_answer").eq("item_id", ids.listen_and_repeat);
      return data?.[0] ?? null;
    })
    .toMatchObject({ scores: { band: expect.any(Number) } });
  const { data } = await admin().from("responses").select("user_answer").eq("item_id", ids.listen_and_repeat).single();
  const recs = (data!.user_answer as { recordings: (string | null)[] }).recordings;
  expect(recs.filter(Boolean)).toHaveLength(7);
  const { data: usage } = await admin().from("usage_log").select("model, audio_seconds").eq("route", "speaking.repeat").order("created_at", { ascending: false }).limit(1);
  expect(usage?.[0]?.model).toBe("azure-speech-pronunciation");
});

test("Take an Interview: 4 questions × answer, rated, feedback per answer, History review", async ({ page }) => {
  await mockSpeech(page);
  let body: { answers: { transcript: string; scores: unknown }[] } | null = null;
  await page.route("**/api/speaking/score", async (r) => {
    body = r.request().postDataJSON();
    await r.fulfill({
      json: {
        band: 4.5,
        components: { pronunciation: 5.5, fluency: 5, prosody: 5, content: 4 },
        overall_summary: "Clear, relevant answers that need more specific examples.",
        answers: [0, 1, 2, 3].map((i) => ({
          content_band: 4,
          summary: `Answer ${i + 1} is relevant.`,
          strengths: ["Direct answer"],
          improvements: ["Add a concrete example"],
          errors: [{ quote: "watch short videos", category: "word_choice", correction: "watch short tutorials", explanation: "More precise." }],
          better_answer: "When I study something new, I usually start with a short tutorial…",
        })),
        cost_usd: 0.05,
      },
    });
  });
  await start(page, "take_an_interview");
  await expect(page.getByText("4 questions, each played once")).toBeVisible();
  await page.getByRole("button", { name: /^Start/ }).click();
  for (let i = 1; i <= 4; i++) {
    await expect(page.getByText(`Question ${i} of 4`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Answer now")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/^4[0-5] s$/)).toBeVisible(); // 45-second countdown
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Finish answer" }).click();
  }
  await expect(page.getByText("Estimated band")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("4.5", { exact: true })).toBeVisible();
  expect(body!.answers).toHaveLength(4);
  expect(body!.answers[0].transcript).toContain("short videos");
  await expect(page.getByText("Answer 1 is relevant.")).toBeVisible();
  await expect(page.locator("del", { hasText: "watch short videos" }).first()).toBeVisible();

  // History shows the same feedback with the transcript
  await page.goto("/history");
  await page.getByRole("link", { name: /Take an Interview/ }).first().click();
  await expect(page.getByText("Answer 2 is relevant.")).toBeVisible();
  await expect(page.getByText(/“I usually watch short videos/).first()).toBeVisible();
  await expect
    .poll(async () => {
      const { data: e } = await admin().from("error_log").select("error_category, responses!inner(item_id)").eq("responses.item_id", ids.take_an_interview);
      return e?.map((x) => x.error_category) ?? [];
    })
    .toContain("speaking_word_choice");
});
