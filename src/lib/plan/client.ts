"use client";
import type { Section, TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { toDateString } from "@/lib/adaptive/srs";

/** Everything the dashboard needs for predictions and today's plan, in parallel. */
export async function loadPlanData() {
  const sb = supabaseBrowser();
  const today = new Date();
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).toISOString();
  const [exams, todays, vocab] = await Promise.all([
    sb.from("attempts").select("finished_at, section_bands, est_band, meta").eq("status", "completed").not("exam_id", "is", null).order("finished_at", { ascending: false }).limit(20),
    sb.from("attempts").select("meta, exam_id, mode").gte("started_at", dayStart).limit(200),
    sb.from("vocab").select("srs_due, last_reviewed_at").limit(5000),
  ]);
  const examRows = (exams.data ?? []).filter((e) => e.finished_at) as { finished_at: string; section_bands: Partial<Record<Section, number>> | null }[];
  const lastExam = examRows[0]?.finished_at ?? null;
  const day = toDateString(today);
  const t = todays.data ?? [];
  return {
    exams: examRows,
    daysSinceExam: lastExam ? Math.floor((today.getTime() - new Date(lastExam).getTime()) / 86_400_000) : null,
    vocabDue: (vocab.data ?? []).filter((v) => v.srs_due.slice(0, 10) <= day).length,
    done: {
      taskTypes: t.map((a) => (a.meta as { task_type?: TaskType })?.task_type).filter(Boolean) as TaskType[],
      vocab: (vocab.data ?? []).some((v) => v.last_reviewed_at && v.last_reviewed_at >= dayStart),
      exam: t.some((a) => a.exam_id),
      drill: t.some((a) => !!(a.meta as { focus?: string })?.focus),
    },
  };
}
