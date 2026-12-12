import { NextResponse } from "next/server";
import { z } from "zod";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { recordUsage } from "@/lib/ai/budget";
import { synthesize } from "@/lib/audio/tts";
import { normTerm } from "@/lib/vocab/entry";

const Body = z.object({ term: z.string().trim().min(1).max(60) });
const STYLE =
  "Say this English word or phrase once, clearly and naturally, the way a friendly North American teacher would pronounce it for a learner. Neutral intonation, no extra words.";

/**
 * Natural pronunciation of a vocabulary word: recorded once with the TTS model
 * (≈ $0.0003) and stored at audio/<owner>/words/<word>.mp3; later plays are free.
 */
export const POST = guarded({ route: "vocab.audio", paid: { estimateUsd: 0.002 }, rateLimit: { limit: 60, windowSec: 60 } }, async (req, { user }) => {
  const env = serverEnv();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const term = normTerm(parsed.data.term);
  if (!term) return NextResponse.json({ error: "not_a_word" }, { status: 422 });
  const name = `${term.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.mp3`;
  const path = `${user.id}/words/${name}`;
  const store = supabaseAdmin().storage.from("audio");
  const { data: existing } = await store.list(`${user.id}/words`, { search: name, limit: 1 });
  if (existing?.some((f) => f.name === name)) return NextResponse.json({ path, cached: true });

  if (!env.OPENAI_API_KEY) return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
  const r = await synthesize(term, "marin", STYLE);
  await recordUsage({
    ownerId: user.id,
    route: "vocab.audio",
    scope: "daily",
    model: env.OPENAI_MODEL_TTS,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    audioSeconds: r.durationSec,
  });
  const { error } = await store.upload(path, r.bytes, { contentType: "audio/mpeg", upsert: true, cacheControl: "31536000" });
  if (error) return NextResponse.json({ error: "upload_failed" }, { status: 500 });
  return NextResponse.json({ path, cached: false });
});
