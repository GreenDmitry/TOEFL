import { NextResponse } from "next/server";
import { z } from "zod";
import { CEFR_LEVELS } from "@config/exam";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { generateItem, ITEM_COST_ESTIMATE_USD } from "@/lib/bank/pipeline";

// One item = generation + checks + blind validation (+ one repair): up to a few minutes.
export const maxDuration = 300;

const Body = z.object({
  taskType: z.enum(PHASE2_TASK_TYPES as [string, ...string[]]),
  level: z.enum(CEFR_LEVELS),
});

/**
 * Generates, validates and stores ONE bank item (plan §4.1). The Settings
 * screen calls this in a loop to fill the bank; each call is pre-checked
 * against the monthly bank budget (BANK_BUDGET_USD).
 */
export const POST = guarded(
  {
    route: "admin.generate-batch",
    paid: { estimateUsd: ITEM_COST_ESTIMATE_USD, scope: "bank" },
    rateLimit: { limit: 20, windowSec: 60 },
  },
  async (req, { user }) => {
    const env = serverEnv();
    if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL_GENERATE || !env.OPENAI_MODEL_SCORE)
      return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const r = await generateItem({
      ownerId: user.id,
      taskType: parsed.data.taskType as (typeof PHASE2_TASK_TYPES)[number],
      level: parsed.data.level,
      route: "admin.generate-batch",
    });
    return NextResponse.json(r);
  },
);
