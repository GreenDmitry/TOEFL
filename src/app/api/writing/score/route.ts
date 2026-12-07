import { NextResponse } from "next/server";
import { z } from "zod";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { scoreWriting } from "@/lib/writing/score";

export const maxDuration = 180;

const Body = z.object({
  itemId: z.uuid(),
  response: z.string().max(6000),
});

/** Scores an Email / Academic Discussion response (daily budget scope). */
export const POST = guarded(
  { route: "writing.score", paid: { estimateUsd: 0.4 }, rateLimit: { limit: 10, windowSec: 60 } },
  async (req, { user }) => {
    const env = serverEnv();
    if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL_SCORE)
      return NextResponse.json({ error: "openai_not_configured" }, { status: 503 });
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    if (parsed.data.response.trim().split(/\s+/).length < 10)
      return NextResponse.json({ error: "too_short", message: "Write at least a few sentences before submitting." }, { status: 422 });

    const admin = supabaseAdmin();
    const [{ data: item }, { data: profile }] = await Promise.all([
      admin.from("items").select("id, task_type, content, owner_id").eq("id", parsed.data.itemId).single(),
      admin.from("profiles").select("feedback_lang").eq("id", user.id).single(),
    ]);
    if (!item || item.owner_id !== user.id) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (item.task_type !== "write_email" && item.task_type !== "write_academic_discussion")
      return NextResponse.json({ error: "not_a_writing_task" }, { status: 400 });

    const result = await scoreWriting({
      ownerId: user.id,
      itemId: item.id,
      taskType: item.task_type,
      prompt: item.content,
      response: parsed.data.response,
      feedbackLang: profile?.feedback_lang === "ru" ? "ru" : "en",
    });
    return NextResponse.json(result);
  },
);
