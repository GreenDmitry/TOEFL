import "server-only";
import { TTS_CONCURRENCY } from "@config/generation";
import type { CefrLevel } from "@config/exam";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { recordUsage, type BudgetScope } from "@/lib/ai/budget";
import type { AudioPlan } from "@/lib/bank/types";
import { hashString, shuffle } from "@/lib/bank/text";
import { mp3Info } from "./mp3";

/**
 * Text-to-speech for listening/speaking items (plan §4.1 step 3):
 * voice casting, role- and level-aware speaking style, synthesis with exact
 * token usage (SSE stream), upload to Supabase Storage.
 * Audio is AI-generated; the player discloses this to the listener.
 */

/** marin and cedar are OpenAI's recommended highest-quality voices. */
export const PREMIUM_VOICES = ["marin", "cedar"] as const;
export const VOICES = ["marin", "cedar", "coral", "sage", "ash", "verse", "ballad", "nova", "alloy", "echo"] as const;
export type Voice = (typeof VOICES)[number];

/** Distinct voices per speaker; lecturers/announcers get a premium voice. Deterministic per item. */
export function castVoices(plan: AudioPlan, seed: number): Voice[] {
  const pool = shuffle([...VOICES], seed);
  const premium = shuffle([...PREMIUM_VOICES], seed + 1);
  const used = new Set<Voice>();
  return plan.speakers.map((s) => {
    const wantPremium = s.kind === "professor" || s.kind === "announcer";
    const pick = (wantPremium ? premium.find((v) => !used.has(v)) : undefined) ?? pool.find((v) => !used.has(v))!;
    used.add(pick);
    return pick;
  });
}

const PACE: Record<CefrLevel, string> = {
  B2: "Speak clearly at a slightly slower than natural pace.",
  C1: "Speak at a natural conversational pace.",
  C2: "Speak at a natural, fairly brisk pace with normal connected speech.",
};

const ROLE_STYLE: Record<AudioPlan["speakers"][number]["kind"], string> = {
  student: "You are a university student talking naturally and informally to someone you know or a staff member.",
  staff: "You are a friendly, efficient university staff member helping a student.",
  professor: "You are an engaging university lecturer explaining ideas to a class, with natural emphasis and short pauses between ideas.",
  announcer: "You are making a clear, friendly announcement to a group of students.",
  interviewer: "You are a calm, encouraging interviewer asking a question.",
  narrator: "You are a neutral narrator.",
};

export function styleFor(kind: AudioPlan["speakers"][number]["kind"], level: CefrLevel): string {
  return `${ROLE_STYLE[kind]} North American English. ${PACE[level]} Do not add or change any words.`;
}

export interface SynthResult {
  bytes: Uint8Array;
  inputTokens: number;
  outputTokens: number;
  durationSec: number;
}

/** One clip via the Speech API with stream_format "sse", which reports exact token usage. */
export async function synthesize(text: string, voice: Voice, instructions: string): Promise<SynthResult> {
  const env = serverEnv();
  if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.OPENAI_MODEL_TTS,
      voice,
      input: text,
      instructions,
      response_format: "mp3",
      stream_format: "sse",
    }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const raw = await res.text();
  const chunks: Buffer[] = [];
  let usage = { input_tokens: 0, output_tokens: 0 };
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6).trim();
    if (!data.startsWith("{")) continue; // e.g. the "[DONE]" end marker
    const ev = JSON.parse(data) as { type: string; audio?: string; usage?: typeof usage };
    if (ev.type === "speech.audio.delta" && ev.audio) chunks.push(Buffer.from(ev.audio, "base64"));
    if (ev.type === "speech.audio.done" && ev.usage) usage = ev.usage;
  }
  const bytes = new Uint8Array(Buffer.concat(chunks));
  const info = mp3Info(bytes);
  if (!info.durationSec) throw new Error("TTS returned no decodable audio");
  return { bytes, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, durationSec: info.durationSec };
}

export interface RecordedClip {
  path: string;
  duration_sec: number;
  voice: string;
  pause_after_sec: number;
}

/**
 * Records every segment of an item's audio plan and uploads the clips to
 * audio/<owner>/items/<itemId>/<n>.mp3. Returns the clip list and cost.
 */
export async function recordItemAudio(o: {
  ownerId: string;
  itemId: string;
  plan: AudioPlan;
  level: CefrLevel;
  scope: BudgetScope;
  route: string;
}): Promise<{ clips: RecordedClip[]; costUsd: number; durationSec: number; voices: string[] }> {
  const env = serverEnv();
  const voices = castVoices(o.plan, hashString(o.itemId));
  const clips: RecordedClip[] = new Array(o.plan.segments.length);
  let cost = 0;
  // Segments are independent: record a few at a time (faster, still under TTS rate limits).
  const recordOne = async (i: number) => {
    const seg = o.plan.segments[i];
    const speaker = o.plan.speakers[seg.speaker] ?? o.plan.speakers[0];
    const voice = voices[seg.speaker] ?? voices[0];
    const r = await synthesize(seg.text, voice, styleFor(speaker.kind, o.level));
    const usd = await recordUsage({
      ownerId: o.ownerId,
      route: o.route,
      scope: o.scope,
      model: env.OPENAI_MODEL_TTS,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      audioSeconds: r.durationSec,
    });
    cost += usd; // add after the await: parallel workers would otherwise overwrite each other
    const path = `${o.ownerId}/items/${o.itemId}/${String(i).padStart(2, "0")}.mp3`;
    const { error } = await supabaseAdmin()
      .storage.from("audio")
      .upload(path, r.bytes, { contentType: "audio/mpeg", upsert: true, cacheControl: "31536000" });
    if (error) throw new Error(`upload failed: ${error.message}`);
    clips[i] = { path, duration_sec: Math.round(r.durationSec * 100) / 100, voice, pause_after_sec: seg.pauseAfterSec };
  };
  let next = 0;
  const worker = async () => {
    while (next < o.plan.segments.length) await recordOne(next++);
  };
  await Promise.all(Array.from({ length: Math.min(TTS_CONCURRENCY, o.plan.segments.length) }, worker));
  const durationSec = clips.reduce((s, c) => s + c.duration_sec + c.pause_after_sec, 0);
  return { clips, costUsd: Math.round(cost * 1e6) / 1e6, durationSec, voices };
}
