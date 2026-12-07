import "server-only";
import { z } from "zod";
import type { TaskType } from "@config/exam";
import { aggregateRubricRuns, roundToHalfBand, WRITING_SCORING } from "@config/scoring";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { callStructured, type UsageContext } from "@/lib/ai/structured";
import { loadPrompt, versionTag } from "@/lib/bank/prompts";
import { countWords } from "@/lib/bank/text";

export const ERROR_CATEGORIES = [
  "article",
  "verb_tense",
  "subject_verb_agreement",
  "preposition",
  "word_choice",
  "collocation",
  "word_form",
  "plural",
  "spelling",
  "punctuation",
  "sentence_structure",
  "register",
  "cohesion",
  "other",
] as const;

const Band = z.number().describe("1–6 in steps of 0.5");
const SUBS = WRITING_SCORING.subScores;

export const RubricRun = z.object({
  band: Band,
  subscores: z.object(Object.fromEntries(SUBS.map((s) => [s, Band])) as Record<(typeof SUBS)[number], typeof Band>),
  summary: z.string().describe("2–3 sentences: overall judgement"),
  strengths: z.array(z.string()).describe("2–3 specific strengths"),
  improvements: z.array(z.string()).describe("2–4 specific, actionable improvements, most important first"),
  errors: z.array(
    z.object({
      quote: z.string().describe("exact span copied from the response"),
      category: z.enum(ERROR_CATEGORIES),
      correction: z.string(),
      explanation: z.string(),
    }),
  ),
});
export type RubricRun = z.infer<typeof RubricRun>;

const Revision = z.object({ corrected: z.string() });
const ModelAnswer = z.object({ model_answer: z.string() });

export interface WritingScore {
  band: number;
  runs: number[];
  subscores: Record<string, number>;
  summary: string;
  strengths: string[];
  improvements: string[];
  errors: RubricRun["errors"];
  corrected: string;
  model_answer: string;
  word_count: number;
  cost_usd: number;
  models: { score: string };
  prompt_version: string;
}

const clampBand = (n: number) => roundToHalfBand(Math.max(1, Math.min(6, n)));

/**
 * Writing scoring (plan §4.2): two independent rubric runs (a third when they
 * disagree by > 0.5 → median), sub-scores, verified error spans, a minimally
 * corrected version and a cached band-6 model answer for the prompt.
 */
export async function scoreWriting(o: {
  ownerId: string;
  itemId: string;
  taskType: Extract<TaskType, "write_email" | "write_academic_discussion">;
  prompt: unknown;
  response: string;
  feedbackLang: "en" | "ru";
}): Promise<WritingScore> {
  const env = serverEnv();
  const model = env.OPENAI_MODEL_SCORE;
  if (!model) throw new Error("OPENAI_MODEL_SCORE is not set");
  const usage: UsageContext = { ownerId: o.ownerId, route: "writing.score", scope: "daily" };
  let cost = 0;

  const sys = loadPrompt("_shared/score-writing.system.md");
  const spec = loadPrompt(`${o.taskType}/score.md`);
  const rev = loadPrompt("_shared/revise-writing.system.md");
  const lang =
    o.feedbackLang === "ru"
      ? "Write summary, strengths, improvements and error explanations in Russian. Keep quotes and corrections in English."
      : "Write all feedback in English.";
  const instructions = `${sys.body}\n\n${spec.body}`;
  const input = `Prompt shown to the test taker:\n${JSON.stringify(o.prompt, null, 2)}\n\nTest taker's response (${countWords(o.response)} words):\n"""\n${o.response}\n"""\n\n${lang}`;

  const run = async () => {
    const r = await callStructured({ model, instructions, input, schema: RubricRun, name: "writing_rubric", effort: "medium", usage });
    cost += r.costUsd;
    return r.data;
  };

  // Model answer is generated once per item and cached on the item.
  const { data: item } = await supabaseAdmin().from("items").select("explanation").eq("id", o.itemId).single();
  const cachedModel = (item?.explanation as { model_answer?: string } | null)?.model_answer;

  const [r1, r2, revision, modelAnswer] = await Promise.all([
    run(),
    run(),
    callStructured({
      model,
      instructions: rev.body,
      input: `Prompt:\n${JSON.stringify(o.prompt, null, 2)}\n\nResponse to correct:\n"""\n${o.response}\n"""`,
      schema: Revision,
      name: "writing_revision",
      effort: "low",
      usage,
    }).then((r) => ((cost += r.costUsd), r.data.corrected)),
    cachedModel
      ? Promise.resolve(cachedModel)
      : callStructured({
          model,
          instructions: rev.body,
          input: `Write a band-6 model answer for this prompt:\n${JSON.stringify(o.prompt, null, 2)}`,
          schema: ModelAnswer,
          name: "writing_model_answer",
          effort: "medium",
          usage,
        }).then(async (r) => {
          cost += r.costUsd;
          await supabaseAdmin()
            .from("items")
            .update({ explanation: { ...((item?.explanation as object) ?? {}), model_answer: r.data.model_answer } })
            .eq("id", o.itemId);
          return r.data.model_answer;
        }),
  ]);

  const runs = [r1, r2];
  let agg = aggregateRubricRuns(runs.map((r) => clampBand(r.band)));
  if (agg.needsThirdRun) {
    runs.push(await run());
    agg = aggregateRubricRuns(runs.map((r) => clampBand(r.band)));
  }

  // Use the run closest to the final band for narrative feedback; average the sub-scores.
  const primary = [...runs].sort((a, b) => Math.abs(a.band - agg.band) - Math.abs(b.band - agg.band))[0];
  const subscores = Object.fromEntries(
    SUBS.map((s) => [s, clampBand(runs.reduce((sum, r) => sum + r.subscores[s], 0) / runs.length)]),
  );
  // Keep only error spans that really occur in the response (no hallucinated quotes).
  const errors = primary.errors.filter((e) => e.quote.trim() && o.response.includes(e.quote.trim()));

  return {
    band: agg.band,
    runs: runs.map((r) => clampBand(r.band)),
    subscores,
    summary: primary.summary,
    strengths: primary.strengths,
    improvements: primary.improvements,
    errors,
    corrected: revision,
    model_answer: modelAnswer,
    word_count: countWords(o.response),
    cost_usd: Math.round(cost * 1e6) / 1e6,
    models: { score: model },
    prompt_version: versionTag([sys, spec, rev]),
  };
}
