import "server-only";
import { z } from "zod";
import { roundToHalfBand } from "@config/scoring";
import { serverEnv } from "@/lib/env";
import { callStructured, type UsageContext } from "@/lib/ai/structured";
import { loadPrompt, versionTag } from "@/lib/bank/prompts";
import { ERROR_CATEGORIES } from "@/lib/writing/score";
import { interviewBand, type AzureScores } from "@/lib/speech/metrics";
import type { InterviewContent } from "@/lib/bank/tasks/speaking";

const Band = z.number().describe("1–6 in steps of 0.5");
const AnswerRating = z.object({
  content_band: Band,
  summary: z.string(),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  errors: z.array(z.object({ quote: z.string(), category: z.enum(ERROR_CATEGORIES), correction: z.string(), explanation: z.string() })),
  better_answer: z.string(),
});
export const InterviewRating = z.object({
  answers: z.array(AnswerRating).describe("One entry per question, in order"),
  overall_summary: z.string().describe("2–3 sentences on the whole interview"),
});

export interface InterviewAnswerInput {
  transcript: string;
  scores: AzureScores | null;
  wpm: number;
  longPauses: number;
  durationSec: number;
}

const clamp = (n: number) => roundToHalfBand(Math.max(1, Math.min(6, n)));

/** Content/language rating by the scoring model + delivery from Azure → interview band (config/scoring.ts INTERVIEW). */
export async function scoreInterview(o: {
  ownerId: string;
  content: InterviewContent;
  expectations: string[];
  answers: InterviewAnswerInput[];
  feedbackLang: "en" | "ru";
}) {
  const env = serverEnv();
  const model = env.OPENAI_MODEL_SCORE;
  if (!model) throw new Error("OPENAI_MODEL_SCORE is not set");
  const usage: UsageContext = { ownerId: o.ownerId, route: "speaking.score", scope: "daily" };
  const spec = loadPrompt("take_an_interview/score.md");
  const lang =
    o.feedbackLang === "ru"
      ? "Write summaries, strengths, improvements and explanations in Russian. Keep quotes, corrections and better_answer in English."
      : "Write all feedback in English.";
  const input = [
    `Interviewer: ${o.content.interviewer_role}. Intro: ${o.content.intro}`,
    `What strong answers do: ${o.expectations.join("; ")}`,
    ...o.content.questions.map(
      (q, i) => `Question ${i + 1}: ${q.text}\nTranscript (${Math.round(o.answers[i]?.durationSec ?? 0)} s): """${o.answers[i]?.transcript || "(nothing recognised)"}"""`,
    ),
    lang,
  ].join("\n\n");

  const r = await callStructured({ model, instructions: spec.body, input, schema: InterviewRating, name: "interview_rating", effort: "medium", usage });
  const ratings = o.content.questions.map((_, i) => r.data.answers[i]);
  // Nothing said → band 1 for that answer, whatever the rater wrote.
  const contentBands = ratings.map((a, i) => (o.answers[i]?.transcript.trim() ? clamp(a?.content_band ?? 1) : 1));
  const content = clamp(contentBands.reduce((s, b) => s + b, 0) / contentBands.length);
  const { band, components } = interviewBand(o.answers, content);
  return {
    band,
    components,
    answers: ratings.map((a, i) => ({
      ...(a ?? { summary: "", strengths: [], improvements: [], errors: [], better_answer: "" }),
      content_band: contentBands[i],
      // keep only error quotes that really occur in the transcript
      errors: (a?.errors ?? []).filter((e) => e.quote.trim() && o.answers[i]?.transcript.toLowerCase().includes(e.quote.trim().toLowerCase())),
    })),
    overall_summary: r.data.overall_summary,
    cost_usd: Math.round(r.costUsd * 1e6) / 1e6,
    models: { score: model },
    prompt_version: versionTag([spec]),
  };
}
export type InterviewScore = Awaited<ReturnType<typeof scoreInterview>>;
