/**
 * Per-model prices in USD, used to compute usage_log.cost_usd.
 *
 * Text/embedding prices VERIFIED from developers.openai.com model pages on
 * 2026-12-07 (Standard tier, short context ≤ 272K input tokens).
 * Audio prices (TTS/STT/Azure) are NOT yet verified — re-check in Phases 3–4.
 *
 * Billing rules applied (per OpenAI docs):
 * - reasoning tokens are billed as output tokens (they are included in output_tokens);
 * - cached input and cache writes have their own rates;
 * - Flex and Batch cost 50 % of Standard; Fast mode costs 2× Standard.
 * Unknown models fall back to DEFAULT_PRICE, which is deliberately expensive
 * so the budget caps err on the safe side.
 *
 * Override or extend without a code change via the env var
 * MODEL_PRICES_JSON='{"my-model":{"inputPer1M":1,"outputPer1M":4}}'.
 */
export interface ModelPrice {
  inputPer1M?: number; // USD per 1M uncached input tokens
  cachedInputPer1M?: number; // USD per 1M cached input tokens
  cacheWritePer1M?: number; // USD per 1M cache-write tokens (30-min retention)
  outputPer1M?: number; // USD per 1M output tokens (incl. reasoning)
  perAudioMinute?: number; // STT / realtime audio
  perMillionChars?: number; // TTS priced by characters
  verified?: string; // date the price was checked against OpenAI's pages
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "gpt-6.2-astra": { inputPer1M: 8, cachedInputPer1M: 0.4, cacheWritePer1M: 10, outputPer1M: 40, verified: "2026-12-07" },
  "gpt-6.2-sol": { inputPer1M: 2, cachedInputPer1M: 0.1, cacheWritePer1M: 2.5, outputPer1M: 10, verified: "2026-12-07" },
  "gpt-6.1-terra": { inputPer1M: 1, cachedInputPer1M: 0.05, cacheWritePer1M: 1.25, outputPer1M: 5, verified: "2026-12-07" },
  "gpt-6-luna": { inputPer1M: 0.1, cachedInputPer1M: 0.01, cacheWritePer1M: 0.125, outputPer1M: 0.5, verified: "2026-12-07" },
  "text-embedding-3-small": { inputPer1M: 0.02, verified: "2026-12-07" },
  // TTS: text input + audio output tokens (measured ≈ 29 audio tokens/s ≈ $0.021 per minute)
  "gpt-4o-mini-tts": { inputPer1M: 0.6, outputPer1M: 12, verified: "2026-12-07" },
  // Unverified placeholders (Phase 4):
  "gpt-4o-transcribe": { perAudioMinute: 0.006 },
  "whisper-1": { perAudioMinute: 0.006 },
  "azure-speech-pronunciation": { perAudioMinute: 0.022 },
};

export const DEFAULT_PRICE: Required<Pick<ModelPrice, "inputPer1M" | "outputPer1M">> = {
  inputPer1M: 15,
  outputPer1M: 60,
};

/** Multiplier for OpenAI processing tiers (service_tier in the response). */
export function tierMultiplier(serviceTier: string | null | undefined): number {
  switch (serviceTier) {
    case "flex":
    case "batch":
      return 0.5;
    case "priority":
    case "fast":
      return 2;
    default:
      return 1;
  }
}

export function priceFor(model: string | undefined | null): ModelPrice & { known: boolean } {
  let overrides: Record<string, ModelPrice> = {};
  try {
    overrides = process.env.MODEL_PRICES_JSON ? JSON.parse(process.env.MODEL_PRICES_JSON) : {};
  } catch {
    overrides = {};
  }
  const p = (model && (overrides[model] ?? MODEL_PRICES[model])) || undefined;
  return p ? { ...p, known: true } : { ...DEFAULT_PRICE, known: false };
}

export interface UsageInput {
  model?: string | null;
  /** Total input tokens as reported by the API (includes cached + cache-write tokens). */
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  /** Output tokens as reported by the API (includes reasoning tokens). */
  outputTokens?: number;
  audioSeconds?: number;
  characters?: number;
  serviceTier?: string | null;
}

export function computeCostUsd(u: UsageInput): number {
  const p = priceFor(u.model);
  const cached = u.cachedInputTokens ?? 0;
  const writes = u.cacheWriteTokens ?? 0;
  const uncached = Math.max(0, (u.inputTokens ?? 0) - cached - writes);
  const tokenCost =
    (uncached * (p.inputPer1M ?? 0) +
      cached * (p.cachedInputPer1M ?? p.inputPer1M ?? 0) +
      writes * (p.cacheWritePer1M ?? p.inputPer1M ?? 0) +
      (u.outputTokens ?? 0) * (p.outputPer1M ?? 0)) /
    1_000_000;
  const cost =
    tokenCost * tierMultiplier(u.serviceTier) +
    ((u.audioSeconds ?? 0) / 60) * (p.perAudioMinute ?? 0) +
    ((u.characters ?? 0) / 1_000_000) * (p.perMillionChars ?? 0);
  return Math.round(cost * 1e6) / 1e6;
}
