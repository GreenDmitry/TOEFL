import { NextResponse } from "next/server";
import { BANK_TARGET_PER_LEVEL, CEFR_LEVELS, TASK_SPECS } from "@config/exam";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";



/** Item-bank stock per task type × level (Settings → Item bank). */
export const GET = guarded({ route: "admin.bank-status" }, async (_req, { user }) => {
  const env = serverEnv();
  const { data, error } = await supabaseAdmin().from("item_stock").select("*").eq("owner_id", user.id);
  if (error) throw error;
  const rows = PHASE2_TASK_TYPES.map((t) => ({
    taskType: t,
    label: TASK_SPECS[t].label,
    section: TASK_SPECS[t].section,
    levels: Object.fromEntries(
      CEFR_LEVELS.map((l) => {
        const r = data?.find((d) => d.task_type === t && d.cefr_level === l);
        return [l, { validated: Number(r?.validated ?? 0), rejected: Number(r?.rejected ?? 0) }];
      }),
    ),
  }));
  return NextResponse.json({
    target: BANK_TARGET_PER_LEVEL,
    rows,
    configured: Boolean(env.OPENAI_API_KEY && env.OPENAI_MODEL_GENERATE && env.OPENAI_MODEL_SCORE),
  });
});
