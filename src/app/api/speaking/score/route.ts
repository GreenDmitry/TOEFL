import { NextResponse } from "next/server";
import { z } from "zod";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { InterviewContent } from "@/lib/bank/tasks/speaking";
import { scoreInterview } from "@/lib/speaking/score";

export const maxDuration = 120;

const Scores = z.object({ accuracy: z.number(), fluency: z.number(), prosody: z.number(), completeness: z.number(), pron: z.number() });
const Body = z.object({
  itemId: z.uuid(),
  answers: z
    .array(
      z.object({
        transcript: z.string().max(3000),
        scores: Scores.nullable(),
        wpm: z.number().min(0).max(400),
        longPauses: z.number().int().min(0).max(100),
        durationSec: z.number().min(0).max(120),
      }),
    )
    .min(1)
    .max(4),
});

/** Scores a Take an Interview attempt (daily budget scope). */
export const POST = guarded(
  { route: "speaking.score", paid: { estimateUsd: 0.25 }, rateLimit: { limit: 10, windowSec: 60 } },
  async (req, { user }) => {
    const env = serverEnv();
    if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL_SCORE) return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    const admin = supabaseAdmin();
    const [{ data: item }, { data: profile }] = await Promise.all([
      admin.from("items").select("id, task_type, content, explanation, owner_id").eq("id", parsed.data.itemId).single(),
      admin.from("profiles").select("feedback_lang").eq("id", user.id).single(),
    ]);
    if (!item || item.owner_id !== user.id) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (item.task_type !== "take_an_interview") return NextResponse.json({ error: "not_an_interview" }, { status: 400 });
    const result = await scoreInterview({
      ownerId: user.id,
      content: InterviewContent.parse(item.content),
      expectations: (item.explanation as { expectations?: string[] } | null)?.expectations ?? [],
      answers: parsed.data.answers,
      feedbackLang: profile?.feedback_lang === "ru" ? "ru" : "en",
    });
    return NextResponse.json(result);
  },
);
