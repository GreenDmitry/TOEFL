/**
 * Per-model prices in USD, used to compute usage_log.cost_usd.
 *
 * ⚠ VERIFY these against the current OpenAI / Azure price pages before relying
 * on the budget numbers — prices change and model names come from env vars.
 * Unknown models fall back to DEFAULT_PRICE, which is deliberately expensive
 * so the daily budget cap errs on the safe side.
 *
 * Override or extend without a code change via the env var
 * MODEL_PRICES_JSON='{"my-model":{"inputPer1M":1,"outputPer1M":4}}'.
 */
export interface ModelPrice {
  inputPer1M?: number; // USD per 1M input tokens
  outputPer1M?: number; // USD per 1M output tokens
  cachedInputPer1M?: number;
  perAudioMinute?: number; // STT / realtime audio
  perMillionChars?: number; // TTS priced by characters
}

export const MODEL_PRICES: Record<string, ModelPrice> = {
  // Placeholder values — fill in / verify (see header).
  "gpt-4o-mini-tts": { inputPer1M: 0.6, outputPer1M: 12 },
  "gpt-4o-transcribe": { perAudioMinute: 0.006 },
  "whisper-1": { perAudioMinute: 0.006 },
  "azure-speech-pronunciation": { perAudioMinute: 0.022 },
};

export const DEFAULT_PRICE: Required<Pick<ModelPrice, "inputPer1M" | "outputPer1M">> = {
  inputPer1M: 15,
  outputPer1M: 60,
};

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
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  characters?: number;
}

export function computeCostUsd(u: UsageInput): number {
  const p = priceFor(u.model);
  const cached = u.cachedInputTokens ?? 0;
  const uncached = Math.max(0, (u.inputTokens ?? 0) - cached);
  const cost =
    (uncached * (p.inputPer1M ?? 0) +
      cached * (p.cachedInputPer1M ?? p.inputPer1M ?? 0) +
      (u.outputTokens ?? 0) * (p.outputPer1M ?? 0)) /
      1_000_000 +
    ((u.audioSeconds ?? 0) / 60) * (p.perAudioMinute ?? 0) +
    ((u.characters ?? 0) / 1_000_000) * (p.perMillionChars ?? 0);
  return Math.round(cost * 1e6) / 1e6;
}
