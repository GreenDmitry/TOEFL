import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { startOfDayInTz, startOfMonthInTz } from "@/lib/time";
import { effectiveSettings } from "@/lib/settings";

/** Spend today / this month vs the caps (Settings screen, plan §5.14). */
export const GET = guarded({ route: "usage" }, async (_req, { user }) => {
  const env = serverEnv();
  const st = await effectiveSettings(user.id);
  const dayStart = startOfDayInTz(env.BUDGET_TIMEZONE);
  const monthStart = startOfMonthInTz(env.BUDGET_TIMEZONE);

  const { data, error } = await supabaseAdmin()
    .from("usage_log")
    .select("route, model, cost_usd, created_at, budget_scope")
    .eq("owner_id", user.id)
    .gte("created_at", monthStart.toISOString());
  if (error) throw error;

  let today = 0;
  let month = 0;
  let bankMonth = 0;
  const byRoute: Record<string, number> = {};
  for (const r of data ?? []) {
    const c = Number(r.cost_usd);
    byRoute[r.route] = (byRoute[r.route] ?? 0) + c;
    if (r.budget_scope === "bank") {
      bankMonth += c;
      continue;
    }
    month += c;
    if (new Date(r.created_at) >= dayStart) today += c;
  }
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  return NextResponse.json({
    todayUsd: round(today),
    monthUsd: round(month),
    dailyBudgetUsd: st.dailyCapUsd,
    remainingTodayUsd: round(Math.max(0, st.dailyCapUsd - today)),
    bankMonthUsd: round(bankMonth),
    bankBudgetUsd: st.bankCapUsd,
    remainingBankUsd: round(Math.max(0, st.bankCapUsd - bankMonth)),
    maxDailyBudgetUsd: st.maxDailyCapUsd,
    maxBankBudgetUsd: st.maxBankCapUsd,
    validatorMode: st.validatorMode,
    validatorModels: st.validatorModels,
    timezone: env.BUDGET_TIMEZONE,
    byRoute: Object.fromEntries(Object.entries(byRoute).map(([k, v]) => [k, round(v)])),
    calls: data?.length ?? 0,
  });
});
