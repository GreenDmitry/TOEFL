import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { openai } from "@/lib/openai";

/**
 * Minimal paid call used to verify the pipeline end-to-end:
 * guard → budget check → OpenAI → usage_log. Phase 2+ routes follow the same shape.
 */
export const POST = guarded({ route: "ai.ping", paid: { estimateUsd: 0.01 } }, async (_req, { recordUsage }) => {
  const env = serverEnv();
  const ai = openai();
  const model = env.OPENAI_MODEL_GENERATE;
  if (!ai || !model) return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });

  const r = await ai.responses.create({
    model,
    input: "Reply with the single word: ready",
    max_output_tokens: 16,
  });
  const cost = await recordUsage({
    model,
    inputTokens: r.usage?.input_tokens,
    cachedInputTokens: r.usage?.input_tokens_details?.cached_tokens,
    outputTokens: r.usage?.output_tokens,
    serviceTier: r.service_tier,
  });
  return NextResponse.json({ text: r.output_text, model, costUsd: cost });
});
