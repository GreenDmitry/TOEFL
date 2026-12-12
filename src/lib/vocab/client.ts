"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { NEW_CARD, toDateString } from "@/lib/adaptive/srs";
import { localDb } from "@/lib/local-db";
import { normTerm, type WordEntry } from "./entry";

export interface VocabRow {
  id: string;
  term: string;
  definition: string | null;
  example: string | null;
  part_of_speech: string | null;
  ipa: string | null;
  translation_ru: string | null;
  examples: string[];
  context: string | null;
  source: string | null;
  srs_due: string;
  srs_interval: number;
  srs_ease: number;
  reps: number;
  correct: number;
  wrong: number;
  mastery: number;
  last_reviewed_at: string | null;
  created_at: string;
}

export const VOCAB_COLUMNS =
  "id, term, definition, example, part_of_speech, ipa, translation_ru, examples, context, source, srs_due, srs_interval, srs_ease, reps, correct, wrong, mastery, last_reviewed_at, created_at";

export type LookupResult = { ok: true; entry: WordEntry; cached: boolean } | { ok: false; message: string };

/** Looks a word up; `onPartial` receives fields as they stream in (cached words arrive at once). */
export async function lookupWord(term: string, context: string, onPartial?: (p: Partial<WordEntry>) => void): Promise<LookupResult> {
  const res = await fetch("/api/vocab/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ term, context }),
  }).catch(() => null);
  if (!res) return { ok: false, message: "No connection." };
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 429) return { ok: false, message: body.error === "budget_exceeded" ? "Today's AI budget is used up." : (body.message ?? "Too many lookups — wait a moment.") };
    if (res.status === 422) return { ok: false, message: "That doesn't look like a word." };
    return { ok: false, message: body.message ?? `Lookup failed (${body.error ?? res.status}).` };
  }
  if (!(res.headers.get("content-type") ?? "").includes("ndjson")) {
    const body = await res.json();
    return { ok: true, entry: body.entry as WordEntry, cached: !!body.cached };
  }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line) as { partial?: Partial<WordEntry>; entry?: WordEntry; error?: string };
      if (msg.partial) onPartial?.(msg.partial);
      if (msg.entry) return { ok: true, entry: msg.entry, cached: false };
      if (msg.error) return { ok: false, message: "Lookup failed — try again." };
    }
    if (done) return { ok: false, message: "Lookup was interrupted — try again." };
  }
}

export async function findVocab(term: string): Promise<VocabRow | null> {
  const { data } = await supabaseBrowser().from("vocab").select(VOCAB_COLUMNS).eq("term", normTerm(term)).maybeSingle();
  return (data as VocabRow | null) ?? null;
}

/** Adds (or refreshes) a word card; keeps its learning progress if it already exists. */
export async function addToVocab(entry: WordEntry, context: string, source: string | null): Promise<VocabRow> {
  const sb = supabaseBrowser();
  const term = normTerm(entry.headword);
  const fields = {
    term,
    definition: entry.definition,
    example: entry.examples[0] ?? null,
    part_of_speech: entry.part_of_speech,
    ipa: entry.ipa,
    translation_ru: entry.translation_ru,
    examples: entry.examples,
    context: context || null,
    source,
  };
  const existing = await findVocab(term);
  const q = existing
    ? sb.from("vocab").update(fields).eq("id", existing.id)
    : sb.from("vocab").insert({ ...fields, srs_due: toDateString(new Date()), srs_interval: NEW_CARD.interval, srs_ease: NEW_CARD.ease, reps: 0 });
  const { data, error } = await q.select(VOCAB_COLUMNS).single();
  if (error) throw error;
  prepareAudio(term);
  return data as VocabRow;
}

export async function listVocab(): Promise<VocabRow[]> {
  const { data, error } = await supabaseBrowser().from("vocab").select(VOCAB_COLUMNS).order("created_at", { ascending: false }).limit(2000);
  if (error) throw error;
  return (data ?? []) as VocabRow[];
}

export async function deleteVocab(id: string) {
  const { error } = await supabaseBrowser().from("vocab").delete().eq("id", id);
  if (error) throw error;
}

export async function saveReview(id: string, patch: Partial<VocabRow>) {
  const { error } = await supabaseBrowser().from("vocab").update(patch).eq("id", id);
  if (error) throw error;
}

let current: HTMLAudioElement | null = null;
const ready = new Map<string, Promise<string | null>>();
const audioKey = (term: string) => `word:${normTerm(term)}`;

/**
 * The word's pronunciation as a playable URL: memory → device (IndexedDB) →
 * one request to the server (which records it the first time). Shared promise,
 * so a prefetch and a tap never download twice.
 */
function wordAudio(term: string): Promise<string | null> {
  const key = audioKey(term);
  let p = ready.get(key);
  if (!p) {
    p = (async () => {
      const db = localDb();
      const hit = await db.audio.get(key).catch(() => undefined);
      if (hit) return URL.createObjectURL(hit.blob);
      const res = await fetch(`/api/vocab/audio?term=${encodeURIComponent(normTerm(term))}`);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      void db.audio.put({ path: key, blob, savedAt: Date.now() }).catch(() => {});
      return URL.createObjectURL(blob);
    })().catch(() => {
      ready.delete(key); // allow a retry later
      return null;
    });
    ready.set(key, p);
  }
  return p;
}

/** Starts getting a word's pronunciation in the background (card opened, practice card shown). */
export function prefetchAudio(term: string) {
  if (term) void wordAudio(term);
}

/** Plays the word's natural pronunciation; falls back to the device voice when offline. */
export async function speak(text: string) {
  const url = await wordAudio(text);
  if (url) {
    current?.pause();
    current = new Audio(url);
    await current.play().catch(() => {});
    return;
  }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch {}
}

/** Records the pronunciation in the background (so practice plays it instantly later). */
export function prepareAudio(term: string) {
  prefetchAudio(term);
}
