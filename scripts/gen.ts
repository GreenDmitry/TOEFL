/**
 * Item-bank generator (plan §4.1 batch mode).
 *
 *   npm run gen -- --task=complete_the_words --level=C1 --count=2
 *   npm run gen -- --task=all --level=all --target=20        # top up to 20 validated per type × level
 *
 * Reads env from the shell (use --env-file for a specific project). Budget:
 * every item is pre-checked against BANK_BUDGET_USD (monthly, scope "bank").
 */
import { CEFR_LEVELS, type CefrLevel, type TaskType } from "@config/exam";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { checkBudget } from "@/lib/ai/budget";
import { serverEnv } from "@/lib/env";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { generateItem, ITEM_COST_ESTIMATE_USD, type GenerateResult } from "@/lib/bank/pipeline";

const arg = (k: string, d?: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;

async function validatedCount(ownerId: string, t: TaskType, l: CefrLevel): Promise<number> {
  const { count } = await supabaseAdmin()
    .from("items")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", ownerId)
    .eq("task_type", t)
    .eq("cefr_level", l)
    .eq("status", "validated");
  return count ?? 0;
}

async function main() {
  const env = serverEnv();
  const tasks = (arg("task", "all") === "all" ? PHASE2_TASK_TYPES : arg("task")!.split(",")) as TaskType[];
  const levels = (arg("level", "all") === "all" ? CEFR_LEVELS : arg("level")!.split(",")) as CefrLevel[];
  const count = arg("count") ? Number(arg("count")) : undefined;
  const target = arg("target") ? Number(arg("target")) : undefined;
  const maxAttempts = Number(arg("max-attempts", "3")); // attempts budget per missing item
  const concurrency = Number(arg("concurrency", "3"));
  if (!count && !target) throw new Error("pass --count=N or --target=N");

  const { data: owner } = await supabaseAdmin().from("profiles").select("id").eq("email", env.OWNER_EMAIL).single();
  if (!owner) throw new Error("no profile for OWNER_EMAIL");
  const ownerId: string = owner.id;

  // Work list of (task, level) attempts.
  const jobs: { taskType: TaskType; level: CefrLevel }[] = [];
  for (const t of tasks)
    for (const l of levels) {
      let n = count ?? 0;
      if (target) {
        const have = await validatedCount(ownerId, t, l);
        n = Math.max(0, target - have) * maxAttempts;
        console.log(`${t} ${l}: have ${have}, need ${Math.max(0, target - have)}`);
      }
      for (let i = 0; i < n; i++) jobs.push({ taskType: t, level: l });
    }

  const results: GenerateResult[] = [];
  let stop = false;

  async function worker() {
    while (!stop) {
      const job = jobs.shift();
      if (!job) return;
      const k = `${job.taskType}/${job.level}`;
      // Stop topping up a (task, level) once the target is reached.
      if (target && (await validatedCount(ownerId, job.taskType, job.level)) >= target) continue;
      const denial = await checkBudget({
        ownerId,
        route: "bank.cli",
        scope: "bank",
        estimateUsd: ITEM_COST_ESTIMATE_USD,
        rateLimit: { limit: 10_000, windowSec: 60 },
      });
      if (denial) {
        console.error("stopping:", JSON.stringify(denial));
        stop = true;
        return;
      }
      try {
        const r = await generateItem({ ownerId, taskType: job.taskType, level: job.level, generateModel: arg("gen-model"), tier: arg("tier") as "flex" | "default" | undefined });
        results.push(r);
        console.log(
          `${r.status.padEnd(13)} ${k.padEnd(32)} -> ${r.level ?? "-"}  $${r.costUsd.toFixed(4)}  ${(r.ms / 1000).toFixed(0)}s  ${r.topic}` +
            (r.issues.length ? `\n    ${r.issues.slice(0, 4).join("\n    ")}` : ""),
        );
      } catch (e) {
        console.error(`error         ${k}: ${(e as Error).message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  const n = (s: GenerateResult["status"]) => results.filter((r) => r.status === s).length;
  const cost = results.reduce((s, r) => s + r.costUsd, 0);
  console.log("\n=== summary");
  console.log(
    `attempts ${results.length}, validated ${n("validated")}, rejected ${n("rejected")}, ` +
      `format_failed ${n("format_failed")}, duplicate ${n("duplicate")}`,
  );
  console.log(`cost $${cost.toFixed(4)}, per validated item $${(cost / Math.max(1, n("validated"))).toFixed(4)}`);
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  if (ms.length) console.log(`time per attempt: median ${(ms[ms.length >> 1] / 1000).toFixed(0)} s, max ${(ms[ms.length - 1] / 1000).toFixed(0)} s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
