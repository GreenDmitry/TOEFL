import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { callStructuredStream } from "@/lib/ai/structured";
import { loadPrompt } from "@/lib/bank/prompts";
import { normTerm, partialEntry, WordEntry } from "@/lib/vocab/entry";

const Body = z.object({
  term: z.string().trim().min(1).max(60),
  context: z.string().max(400).optional(),
});

/**
 * Dictionary entry for a word in its sentence (Vocabulary). Each (word, sentence)
 * pair is generated once with the cheapest model and cached; repeats are free.
 */
export const POST = guarded(
  { route: "vocab.lookup", paid: { estimateUsd: 0.002 }, rateLimit: { limit: 60, windowSec: 60 } },
  async (req, { user }) => {
    const env = serverEnv();
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const term = normTerm(parsed.data.term);
    if (!term || term.length > 40 || term.split(" ").length > 4) return NextResponse.json({ error: "not_a_word" }, { status: 422 });
    const context = (parsed.data.context ?? "").replace(/\s+/g, " ").trim();
    const contextHash = context ? createHash("sha256").update(context.toLowerCase()).digest("hex").slice(0, 16) : "";

    const admin = supabaseAdmin();
    const { data: hit } = await admin
      .from("word_lookups")
      .select("entry")
      .eq("owner_id", user.id)
      .eq("term", term)
      .eq("context_hash", contextHash)
      .maybeSingle();
    if (hit) return NextResponse.json({ entry: hit.entry, cached: true });

    if (!env.OPENAI_API_KEY) return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
    // Stream: one JSON line per update, so the card shows the translation within a fraction of a second.
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(ctrl) {
        let sent = "";
        try {
          const r = await callStructuredStream(
            {
              model: env.OPENAI_MODEL_LOOKUP,
              instructions: loadPrompt("_shared/lookup.md").body,
              input: context ? `Word: ${term}\nSentence: ${context}` : `Word: ${term}`,
              schema: WordEntry,
              name: "dictionary_entry",
              effort: "none", // measured: same entries, ~30 % faster and cheaper than "low"
              maxOutputTokens: 1500,
              usage: { ownerId: user.id, route: "vocab.lookup", scope: "daily" },
            },
            (soFar) => {
              const p = JSON.stringify(partialEntry(soFar));
              if (p !== sent) {
                sent = p;
                ctrl.enqueue(enc.encode(`{"partial":${p}}\n`));
              }
            },
          );
          await admin
            .from("word_lookups")
            .upsert({ owner_id: user.id, term, context_hash: contextHash, entry: r.data, model: r.model }, { onConflict: "owner_id,term,context_hash" });
          ctrl.enqueue(enc.encode(`${JSON.stringify({ entry: r.data, cached: false, costUsd: r.costUsd, ms: r.ms })}\n`));
        } catch (e) {
          ctrl.enqueue(enc.encode(`${JSON.stringify({ error: "lookup_failed", message: String((e as Error).message).slice(0, 200) })}\n`));
        }
        ctrl.close();
      },
    });
    return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
  },
);
