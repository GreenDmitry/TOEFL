/**
 * Phase 2 acceptance: writing scores must be consistent within ±0.5 across reruns.
 * Scores fixed sample responses N times against the exemplar prompts.
 *   npm run score:check -- --reps=3
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { TASKS } from "@/lib/bank/tasks";
import { scoreWriting } from "@/lib/writing/score";

const arg = (k: string, d?: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;

// Original sample responses of clearly different quality.
const SAMPLES = {
  write_email: {
    label: "weak email (expected ~3–4)",
    text: `Dear Professor Lindqvist,

I am writing you because I can not come to the presentation on next Thursday. My family have a event in other country and I must to go there. I am very sorry for this.

I did the market research part, so maybe I can send my slides to my group before. Also I can record a video of my part. Is it possible to do other assessment for me? Please tell me what I should do.

Thank you,
Daniel`,
  },
  write_academic_discussion: {
    label: "strong discussion post (expected ~5–6)",
    text: `Both Mia and Daniel make valid points, but I think the most effective approach depends on whether people actually have a realistic alternative to driving. A congestion fee only changes behaviour if commuters can switch to something reliable; otherwise it simply becomes an extra tax on those who have no choice. That is why I would combine the two ideas rather than choose one. In my city, for example, a modest charge could fund more frequent buses and protected bike lanes on the main routes into the centre. Once those services are genuinely convenient, the fee becomes a nudge rather than a punishment, and lower-income residents benefit directly from the money it raises. Free transport on its own, by contrast, risks attracting people who already walk or cycle, without persuading many drivers to leave their cars at home.`,
  },
} as const;

async function main() {
  const env = serverEnv();
  const reps = Number(arg("reps", "3"));
  const { data: owner } = await supabaseAdmin().from("profiles").select("id").eq("email", env.OWNER_EMAIL).single();
  const ownerId: string = owner!.id;
  let worst = 0;
  let cost = 0;

  for (const [taskType, sample] of Object.entries(SAMPLES) as [keyof typeof SAMPLES, (typeof SAMPLES)[keyof typeof SAMPLES]][]) {
    const def = TASKS[taskType]!;
    const ex = JSON.parse(readFileSync(path.join(process.cwd(), "prompts", taskType, "exemplar.json"), "utf8"));
    const built = def.build(def.genSchema.parse(ex), 1);
    const { data: item, error } = await supabaseAdmin()
      .from("items")
      .insert({
        owner_id: ownerId,
        section: "writing",
        task_type: taskType,
        cefr_level: "C1",
        content: built.content,
        explanation: built.explanation,
        status: "retired",
        topic: "score-check",
      })
      .select("id")
      .single();
    if (error) throw error;

    const bands: number[] = [];
    for (let i = 0; i < reps; i++) {
      const r = await scoreWriting({
        ownerId,
        itemId: item.id,
        taskType,
        prompt: built.content,
        response: sample.text,
        feedbackLang: "en",
      });
      bands.push(r.band);
      cost += r.cost_usd;
      console.log(
        `${taskType} rep ${i + 1}: band ${r.band} (runs ${r.runs.join(", ")})  errors ${r.errors.length}  $${r.cost_usd.toFixed(4)}` +
          (i === 0 ? `\n   subscores ${JSON.stringify(r.subscores)}\n   summary: ${r.summary}` : ""),
      );
    }
    const spread = Math.max(...bands) - Math.min(...bands);
    worst = Math.max(worst, spread);
    console.log(`→ ${sample.label}: bands ${bands.join(", ")}, spread ${spread}\n`);
    await supabaseAdmin().from("items").delete().eq("id", item.id);
  }
  console.log(`max spread ${worst} (acceptance: ≤ 0.5) — ${worst <= 0.5 ? "PASS" : "FAIL"}; cost $${cost.toFixed(4)}`);
  process.exit(worst <= 0.5 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
