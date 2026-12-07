import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "../src/lib/bank/tasks";
import type { McqKey } from "../src/lib/bank/tasks/mcq";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * Listening flows with real MP3 clips (1-second TTS excerpts, so a whole
 * conversation plays in ~11 s). Items are built from the original exemplars.
 */
test.describe.configure({ mode: "serial" });
const LEVEL = "C2";
const ids: Record<string, string> = {};
const clip = readFileSync("test-fixtures/short.mp3");

async function cleanup() {
  const a = admin();
  const { data } = await a.from("items").select("id, audio_paths").eq("topic", "e2e-listen");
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
  await a.from("items").update({ status: "retired" }).eq("owner_id", owner).eq("section", "listening").eq("cefr_level", LEVEL).eq("status", "validated");
  for (const t of ["listen_conversation", "listen_choose_response"] as const) {
    const def = TASKS[t]!;
    const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"));
    const built = def.build(def.genSchema.parse(ex), 5);
    const { data, error } = await a
      .from("items")
      .insert({ owner_id: owner, section: "listening", task_type: t, cefr_level: LEVEL, content: built.content, answer_key: built.answer_key, explanation: built.explanation, status: "draft", topic: "e2e-listen" })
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
    await a
      .from("items")
      .update({ status: "validated", content: { ...(built.content as object), audio }, audio_paths: audio.map((x) => x.path) })
      .eq("id", data.id);
    ids[t] = data.id;
  }
});

test.afterAll(async () => {
  await cleanup();
  const owner = await ownerId();
  await admin().from("items").update({ status: "validated" }).eq("owner_id", owner).eq("section", "listening").eq("status", "retired");
});

async function start(page: Page, t: string) {
  await loginOk(page);
  await page.goto(`/practice/${t}`);
  await page.getByRole("radio", { name: LEVEL }).click();
  await page.getByRole("spinbutton").fill("1");
  await page.getByRole("button", { name: "Start" }).click();
}

test("Conversation: play once, speaker highlight, questions after the audio, transcript in feedback", async ({ page }) => {
  await start(page, "listen_conversation");
  await expect(page.getByText("Tap to play — you can listen once")).toBeVisible();
  await expect(page.getByText("The questions appear after the audio ends.")).toBeVisible();
  await expect(page.getByText("Why does the student go to the housing office?")).toBeHidden();
  await page.getByRole("button", { name: "Play audio" }).click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await expect(page.locator(".animate-pulse.bg-sec-listening").first()).toBeVisible(); // current speaker
  await expect(page.getByText("Audio finished")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /Replay audio|Play audio/ })).toBeDisabled(); // played once
  await expect(page.getByText("Why does the student go to the housing office?")).toBeVisible();

  const { data } = await admin().from("items").select("answer_key").eq("id", ids.listen_conversation).single();
  const key = (data!.answer_key as McqKey).answers;
  for (const k of key) await page.keyboard.press(String(k + 1));
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText(`${key.length} / ${key.length} correct`)).toBeVisible();
  await page.getByText("Transcript").click();
  await expect(page.getByText(/won't turn off/).first()).toBeVisible();
  // clips are now cached on the device for offline use
  const cached = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const r = indexedDB.open("toefl-prep");
        r.onsuccess = () => {
          const q = r.result.transaction("audio").objectStore("audio").count();
          q.onsuccess = () => res(q.result);
        };
      }),
  );
  expect(cached).toBeGreaterThanOrEqual(8);
});

test("Practice replay mode: replay after the end, wrong answer logged as a listening weak spot", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("listening-replay", "1"));
  await start(page, "listen_choose_response");
  await expect(page.getByText("Tap to play (practice mode: replay allowed)")).toBeVisible();
  await page.getByRole("button", { name: "Play audio" }).click();
  await expect(page.getByText("Finished — tap to replay")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Replay audio" })).toBeEnabled();
  const { data } = await admin().from("items").select("answer_key").eq("id", ids.listen_choose_response).single();
  const k = (data!.answer_key as McqKey).answers[0];
  await page.keyboard.press(String(((k + 1) % 4) + 1)); // wrong on purpose
  await page.getByRole("button", { name: "Check answers" }).click();
  await expect(page.getByText("0 / 1 correct")).toBeVisible();
  await expect
    .poll(async () => {
      const { data: e } = await admin().from("error_log").select("error_category, responses!inner(item_id)").eq("responses.item_id", ids.listen_choose_response);
      return e?.map((x) => x.error_category) ?? [];
    })
    .toContain("listen_pragmatics");
});
