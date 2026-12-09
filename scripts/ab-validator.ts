/**
 * A/B test: re-review stored items with another validator model and compare
 * with the stored verdict.
 *   npm run gen:ab -- --model=gpt-6.2-sol --effort=high
 */
import type { CefrLevel, TaskType } from "@config/exam";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { reviewStored } from "@/lib/bank/pipeline";

const arg = (k: string, d?: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;

async function main() {
  const env = serverEnv();
  const model = arg("model", "gpt-6.2-sol")!;
  const effort = arg("effort", "high") as "low" | "medium" | "high";
  const { data: owner } = await supabaseAdmin().from("profiles").select("id").eq("email", env.OWNER_EMAIL).single();
  const ownerId: string = owner!.id;
  const { data: items } = await supabaseAdmin()
    .from("items")
    .select("id, task_type, cefr_level, status, content, answer_key, explanation")
    .eq("owner_id", ownerId)
    .neq("section", "listening")
    .in("status", ["validated", "rejected"])
    .order("created_at")
    .limit(Number(arg("limit", "40")));

  const rows = await Promise.all(
    (items ?? []).map(async (it) => {
      const t0 = Date.now();
      const r = await reviewStored(
        it.task_type as TaskType,
        { content: it.content, answer_key: it.answer_key, explanation: it.explanation, dedupText: "" },
        it.cefr_level as CefrLevel,
        model,
        { ownerId, route: "bank.ab", scope: "bank" },
        effort,
      );
      return { it, r, ms: Date.now() - t0 };
    }),
  );

  let agree = 0;
  let cost = 0;
  const ms = rows.map((x) => x.ms).sort((a, b) => a - b);
  for (const { it, r } of rows) {
    const stored = it.status === "validated";
    if (stored === r.accept) agree++;
    cost += r.cost;
    console.log(
      `${stored === r.accept ? "agree   " : "DISAGREE"} ${String(it.task_type).padEnd(26)} stored=${stored ? "accept" : "reject"} ${model}=${r.accept ? "accept" : "reject"}  $${r.cost.toFixed(4)}` +
        (stored !== r.accept ? `\n    ${r.issues.slice(0, 3).join("\n    ")}` : ""),
    );
  }
  console.log(
    `\nagreement ${agree}/${rows.length}, ${model}/${effort} cost $${cost.toFixed(4)} ($${(cost / Math.max(1, rows.length)).toFixed(4)} per review), median ${(ms[ms.length >> 1] / 1000).toFixed(0)} s, max ${(ms[ms.length - 1] / 1000).toFixed(0)} s`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
