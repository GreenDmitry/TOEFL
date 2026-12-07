import "server-only";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { startOfDayInTz, startOfMonthInTz } from "@/lib/time";
import { computeCostUsd, type UsageInput } from "@config/pricing";
import { denialFromRpc, type GuardDenial } from "@/lib/api/owner";
import { effectiveSettings } from "@/lib/settings";

/**
 * Budget scopes (plan §6):
 * - daily: practice + scoring, capped by DAILY_BUDGET_USD per local day;
 * - bank:  item-bank generation + validation, capped by BANK_BUDGET_USD per local month.
 */
export type BudgetScope = "daily" | "bank";

export interface BudgetCheck {
  ownerId: string;
  route: string;
  /** null = free route: rate limit only. */
  scope: BudgetScope | null;
  estimateUsd?: number;
  rateLimit: { limit: number; windowSec: number };
}

/** Effective cap (in-app value clamped to the env ceiling) and the start of its period. */
export async function budgetFor(scope: BudgetScope, ownerId: string) {
  const env = serverEnv();
  const st = await effectiveSettings(ownerId);
  return scope === "bank"
    ? { capUsd: st.bankCapUsd, periodStart: startOfMonthInTz(env.BUDGET_TIMEZONE) }
    : { capUsd: st.dailyCapUsd, periodStart: startOfDayInTz(env.BUDGET_TIMEZONE) };
}

/** Atomic rate-limit + budget check in Postgres. Returns a denial, or null when allowed. */
export async function checkBudget(c: BudgetCheck): Promise<GuardDenial | { status: 503; error: "guard_unavailable" } | null> {
  const b = c.scope ? await budgetFor(c.scope, c.ownerId) : null;
  const { data, error } = await supabaseAdmin().rpc("api_guard", {
    p_owner: c.ownerId,
    p_route: c.route,
    p_limit: c.rateLimit.limit,
    p_window_seconds: c.rateLimit.windowSec,
    p_budget_usd: b ? b.capUsd : null,
    p_estimate_usd: c.estimateUsd ?? 0,
    p_period_start: (b?.periodStart ?? new Date()).toISOString(),
    p_scope: c.scope ?? "daily",
  });
  if (error) {
    console.error("api_guard failed", error);
    return { status: 503, error: "guard_unavailable" }; // fail closed
  }
  return denialFromRpc(data);
}

export interface UsageRecord extends UsageInput {
  ownerId: string;
  route: string;
  scope: BudgetScope;
}

/** Logs one paid call; returns its cost in USD. */
export async function recordUsage(u: UsageRecord): Promise<number> {
  const cost = computeCostUsd(u);
  const { error } = await supabaseAdmin()
    .from("usage_log")
    .insert({
      owner_id: u.ownerId,
      route: u.route,
      model: u.model ?? null,
      input_tokens: u.inputTokens ?? 0,
      output_tokens: u.outputTokens ?? 0,
      audio_seconds: u.audioSeconds ?? 0,
      cost_usd: cost,
      budget_scope: u.scope,
    });
  if (error) console.error("usage_log insert failed", error);
  return cost;
}
