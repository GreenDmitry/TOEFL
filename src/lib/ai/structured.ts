import "server-only";
import type { z } from "zod";
import OpenAI from "openai";
import { serverEnv } from "@/lib/env";
import { toStrictJsonSchema } from "@/lib/bank/json-schema";
import { recordUsage, type BudgetScope } from "./budget";

let client: OpenAI | null = null;
function ai(): OpenAI {
  const env = serverEnv();
  if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  if (!client) client = new OpenAI({ apiKey: env.OPENAI_API_KEY, maxRetries: 2, timeout: 10 * 60_000 });
  return client;
}

export interface UsageContext {
  ownerId: string;
  route: string;
  scope: BudgetScope;
}

export interface StructuredCall<T> {
  model: string;
  /** Static part first (cache-friendly): system rules, task spec, exemplars. */
  instructions: string;
  /** Variable part: the actual request. */
  input: string;
  schema: z.ZodType<T>;
  name: string;
  effort?: "none" | "low" | "medium" | "high";
  tier?: "flex" | "default";
  maxOutputTokens?: number;
  usage: UsageContext;
}

export interface StructuredResult<T> {
  data: T;
  costUsd: number;
  model: string;
  serviceTier: string | null;
  usage: { input: number; cached: number; output: number; reasoning: number };
  ms: number;
}

/**
 * One Responses API call with Structured Outputs (strict JSON Schema),
 * Zod-validated, with usage logged against the given budget scope.
 * Flex requests that are refused for capacity fall back to the default tier.
 */
export async function callStructured<T>(c: StructuredCall<T>): Promise<StructuredResult<T>> {
  const t0 = Date.now();
  const format = { type: "json_schema" as const, name: c.name, schema: toStrictJsonSchema(c.schema), strict: true };
  const request = (tier: "flex" | "default") =>
    ai().responses.create({
      model: c.model,
      instructions: c.instructions,
      input: c.input,
      text: { format },
      reasoning: { effort: c.effort ?? "medium" },
      max_output_tokens: c.maxOutputTokens ?? 16_000,
      ...(tier === "flex" ? { service_tier: "flex" as const } : {}),
    });

  let res;
  try {
    res = await request(c.tier ?? "default");
  } catch (e) {
    const status = (e as { status?: number }).status;
    const msg = String((e as Error).message ?? "");
    // Flex refused for capacity (429/503), or not offered for this model (400 mentioning service_tier).
    if (c.tier === "flex" && (status === 429 || status === 503 || (status === 400 && /service_tier/.test(msg))))
      res = await request("default");
    else throw e;
  }

  const u = res.usage;
  const details = u?.input_tokens_details as { cached_tokens?: number; cache_write_tokens?: number } | undefined;
  const costUsd = await recordUsage({
    ownerId: c.usage.ownerId,
    route: c.usage.route,
    scope: c.usage.scope,
    model: c.model,
    inputTokens: u?.input_tokens,
    cachedInputTokens: details?.cached_tokens,
    cacheWriteTokens: details?.cache_write_tokens,
    outputTokens: u?.output_tokens,
    serviceTier: res.service_tier,
  });

  if (res.status === "incomplete") throw new Error(`${c.name}: response incomplete (${res.incomplete_details?.reason ?? "unknown"})`);
  const parsed = c.schema.safeParse(JSON.parse(res.output_text));
  if (!parsed.success) throw new Error(`${c.name}: output failed schema: ${parsed.error.issues.slice(0, 3).map((i) => i.message).join("; ")}`);

  return {
    data: parsed.data,
    costUsd,
    model: c.model,
    serviceTier: res.service_tier ?? null,
    usage: {
      input: u?.input_tokens ?? 0,
      cached: details?.cached_tokens ?? 0,
      output: u?.output_tokens ?? 0,
      reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
    },
    ms: Date.now() - t0,
  };
}

/** Embedding for duplicate detection (logged under the given scope). */
export async function embed(text: string, usage: UsageContext): Promise<number[]> {
  const env = serverEnv();
  const r = await ai().embeddings.create({ model: env.OPENAI_MODEL_EMBED, input: text.slice(0, 8000) });
  await recordUsage({ ...usage, model: env.OPENAI_MODEL_EMBED, inputTokens: r.usage.prompt_tokens });
  return r.data[0].embedding;
}

/**
 * Streaming variant for latency-sensitive calls (dictionary lookups):
 * `onText` receives the JSON text accumulated so far; the parsed result
 * and the usage are recorded when the response completes.
 */
export async function callStructuredStream<T>(c: StructuredCall<T>, onText: (soFar: string) => void): Promise<StructuredResult<T>> {
  const t0 = Date.now();
  const format = { type: "json_schema" as const, name: c.name, schema: toStrictJsonSchema(c.schema), strict: true };
  const stream = ai().responses.stream({
    model: c.model,
    instructions: c.instructions,
    input: c.input,
    text: { format },
    reasoning: { effort: (c.effort ?? "medium") as "low" },
    max_output_tokens: c.maxOutputTokens ?? 4_000,
  });
  let text = "";
  stream.on("response.output_text.delta", (e) => {
    text += e.delta;
    onText(text);
  });
  const res = await stream.finalResponse();
  const u = res.usage;
  const details = u?.input_tokens_details as { cached_tokens?: number } | undefined;
  const costUsd = await recordUsage({
    ownerId: c.usage.ownerId,
    route: c.usage.route,
    scope: c.usage.scope,
    model: c.model,
    inputTokens: u?.input_tokens,
    cachedInputTokens: details?.cached_tokens,
    outputTokens: u?.output_tokens,
    serviceTier: res.service_tier,
  });
  const parsed = c.schema.safeParse(JSON.parse(res.output_text));
  if (!parsed.success) throw new Error(`${c.name}: output failed schema`);
  return {
    data: parsed.data,
    costUsd,
    model: c.model,
    serviceTier: res.service_tier ?? null,
    usage: { input: u?.input_tokens ?? 0, cached: details?.cached_tokens ?? 0, output: u?.output_tokens ?? 0, reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0 },
    ms: Date.now() - t0,
  };
}
