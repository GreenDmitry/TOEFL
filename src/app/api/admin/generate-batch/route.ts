import { NextResponse } from "next/server";
import { z } from "zod";
import { BANK_TARGET_PER_LEVEL, CEFR_LEVELS } from "@config/exam";
import { FOCUS_SPECS } from "@config/focus";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { generateItem, ITEM_COST_ESTIMATE_USD } from "@/lib/bank/pipeline";

// One item = generation + checks + blind validation (+ one repair): up to a few minutes.
export const maxDuration = 300;

const Body = z.object({
  taskType: z.enum(PHASE2_TASK_TYPES as [string, ...string[]]),
  level: z.enum(CEFR_LEVELS),
  /** weak-spot category for a targeted item (always generated) */
  focus: z.enum(Object.keys(FOCUS_SPECS) as [string, ...string[]]).optional(),
  /** practice "generate a new item": allowed beyond the bank target */
  force: z.boolean().optional(),
  /** optional topic chosen by the user (on-demand generation) */
  topic: z
    .string()
    .trim()
    .max(80)
    .transform((t) => t.replace(/[\r\n]+/g, " "))
    .optional(),
  /** bank-fill target per level chosen in Settings (capped) */
  target: z.number().int().min(1).max(100).optional(),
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
    const { taskType, level, focus, force, topic, target } = parsed.data;
    // Server-side target: bank fills stop at BANK_TARGET_PER_LEVEL regardless of
    // how many tabs/devices run the Fill loop. Focused and on-demand items are exempt.
    if (!focus && !force) {
      const { count } = await supabaseAdmin()
        .from("items")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", user.id)
        .eq("task_type", taskType)
        .eq("cefr_level", level)
        .eq("status", "validated");
      if ((count ?? 0) >= (target ?? BANK_TARGET_PER_LEVEL))
        return NextResponse.json({ status: "skipped", reason: "target_reached", taskType, level, have: count });
    }
    const r = await generateItem({
      ownerId: user.id,
      taskType: taskType as (typeof PHASE2_TASK_TYPES)[number],
      level,
      focus,
      topic: topic || undefined,
      route: focus ? "admin.generate-focused" : "admin.generate-batch",
      // the user is waiting for on-demand/targeted items: skip the slower flex queue
      tier: focus || force ? "default" : undefined,
    });
    return NextResponse.json(r);
  },
);
