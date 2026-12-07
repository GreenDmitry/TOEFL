import "server-only";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type ValidatorMode = "primary" | "strong" | "both";

export interface EffectiveSettings {
  dailyCapUsd: number;
  bankCapUsd: number;
  maxDailyCapUsd: number;
  maxBankCapUsd: number;
  validatorMode: ValidatorMode;
  /** Models that must ALL accept an item, in call order. */
  validatorModels: string[];
}

/** Clamp an in-app value to [0, ceiling]; null/invalid falls back to the env default. */
export function clampCap(value: unknown, fallback: number, ceiling: number): number {
  const n = value == null ? NaN : Number(value);
  const v = Number.isFinite(n) ? n : fallback;
  return Math.max(0, Math.min(ceiling, v));
}

export function validatorModelsFor(mode: ValidatorMode, primary: string, strong: string | undefined): string[] {
  if (mode === "strong" && strong) return [strong];
  if (mode === "both" && strong && strong !== primary) return [strong, primary];
  return [primary];
}

/**
 * Settings the server actually applies. In-app values (profiles) can move a
 * cap anywhere between 0 and the env ceiling; they can never exceed it.
 */
export async function effectiveSettings(ownerId: string): Promise<EffectiveSettings> {
  const env = serverEnv();
  const { data } = await supabaseAdmin()
    .from("profiles")
    .select("daily_budget_usd, bank_budget_usd, validator_mode")
    .eq("id", ownerId)
    .maybeSingle();
  const maxDaily = Math.max(env.MAX_DAILY_BUDGET_USD, 0);
  const maxBank = Math.max(env.MAX_BANK_BUDGET_USD, 0);
  const mode = (["primary", "strong", "both"] as const).includes(data?.validator_mode)
    ? (data!.validator_mode as ValidatorMode)
    : "primary";
  return {
    dailyCapUsd: clampCap(data?.daily_budget_usd, Math.min(env.DAILY_BUDGET_USD, maxDaily), maxDaily),
    bankCapUsd: clampCap(data?.bank_budget_usd, Math.min(env.BANK_BUDGET_USD, maxBank), maxBank),
    maxDailyCapUsd: maxDaily,
    maxBankCapUsd: maxBank,
    validatorMode: mode,
    validatorModels: validatorModelsFor(mode, env.OPENAI_MODEL_VALIDATE, env.OPENAI_MODEL_SCORE),
  };
}
