import { NextResponse, type NextRequest } from "next/server";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { recordUsage } from "@/lib/ai/budget";
import { synthesize } from "@/lib/audio/tts";
import { normTerm } from "@/lib/vocab/entry";

const STYLE =
  "Say this English word or phrase once, clearly and naturally, the way a friendly North American teacher would pronounce it for a learner. Neutral intonation, no extra words.";

const mp3 = (bytes: Uint8Array | ArrayBuffer) =>
  new Response(bytes as BodyInit, {
    // the same word always sounds the same: let the browser keep it
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=31536000, immutable" },
  });

/**
 * GET /api/vocab/audio?term=… → the word's pronunciation as MP3, in ONE request.
 * Recorded once with the TTS model (≈ $0.0006) and stored at
 * audio/<owner>/words/<word>.mp3; later requests return the stored file.
 */
export const GET = guarded({ route: "vocab.audio", paid: { estimateUsd: 0.002 }, rateLimit: { limit: 120, windowSec: 60 } }, async (req: NextRequest, { user }) => {
  const env = serverEnv();
  const term = normTerm(req.nextUrl.searchParams.get("term") ?? "").slice(0, 60);
  if (!term) return NextResponse.json({ error: "not_a_word" }, { status: 422 });
  const path = `${user.id}/words/${term.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.mp3`;
  const store = supabaseAdmin().storage.from("audio");

  const { data: stored } = await store.download(path);
  if (stored) return mp3(await stored.arrayBuffer());

  if (!env.OPENAI_API_KEY) return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
  const r = await synthesize(term, "marin", STYLE);
  // answer first; store and log in the background
  void Promise.all([
    store.upload(path, r.bytes, { contentType: "audio/mpeg", upsert: true, cacheControl: "31536000" }),
    recordUsage({
      ownerId: user.id,
      route: "vocab.audio",
      scope: "daily",
      model: env.OPENAI_MODEL_TTS,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      audioSeconds: r.durationSec,
    }),
  ]).catch(() => {});
  return mp3(r.bytes);
});
