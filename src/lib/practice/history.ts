"use client";
import type { TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { BankItem } from "./client";

export interface AttemptRow {
  id: string;
  mode: string;
  section: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  meta: { task_type?: TaskType; level?: string; items?: number; correct?: number; total?: number; band?: number };
}

export async function listAttempts(limit = 100): Promise<AttemptRow[]> {
  const { data, error } = await supabaseBrowser()
    .from("attempts")
    .select("id, mode, section, status, started_at, finished_at, meta")
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as AttemptRow[];
}

export interface ResponseRow {
  id: string;
  user_answer: unknown;
  is_correct: boolean | null;
  time_ms: number | null;
  scores: Record<string, unknown> | null;
  feedback: unknown;
  created_at: string;
  item: BankItem;
}

export async function loadAttempt(id: string): Promise<{ attempt: AttemptRow; responses: ResponseRow[] }> {
  const sb = supabaseBrowser();
  const [{ data: attempt, error: e1 }, { data: responses, error: e2 }] = await Promise.all([
    sb.from("attempts").select("id, mode, section, status, started_at, finished_at, meta").eq("id", id).single(),
    sb
      .from("responses")
      .select(
        "id, user_answer, is_correct, time_ms, scores, feedback, created_at, item:items(id, task_type, section, cefr_level, difficulty, content, answer_key, explanation)",
      )
      .eq("attempt_id", id)
      .order("created_at"),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  return { attempt: attempt as AttemptRow, responses: (responses ?? []) as unknown as ResponseRow[] };
}

export interface WeakSpot {
  category: string;
  total: number;
  last7: number;
  prev7: number;
  taskTypes: string[];
}

/** Error categories ranked by frequency, with a 7-day trend (plan §4.4). */
export async function weakSpots(): Promise<WeakSpot[]> {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data, error } = await supabaseBrowser()
    .from("error_log")
    .select("error_category, task_type, created_at")
    .eq("resolved", false)
    .gte("created_at", since)
    .limit(5000);
  if (error) throw error;
  const now = Date.now();
  const map = new Map<string, WeakSpot>();
  for (const r of data ?? []) {
    const w: WeakSpot = map.get(r.error_category) ?? { category: r.error_category, total: 0, last7: 0, prev7: 0, taskTypes: [] };
    const age = (now - new Date(r.created_at).getTime()) / 86_400_000;
    w.total++;
    if (age <= 7) w.last7++;
    else if (age <= 14) w.prev7++;
    if (!w.taskTypes.includes(r.task_type)) w.taskTypes.push(r.task_type);
    map.set(r.error_category, w);
  }
  return [...map.values()].sort((a, b) => b.last7 - a.last7 || b.total - a.total);
}

/** Task type to drill for an error category (basic Phase 2 targeting). */
export function drillFor(w: WeakSpot): string {
  if (w.category.startsWith("ctw_")) return "complete_the_words";
  if (w.category === "word_order") return "build_a_sentence";
  if (w.category.startsWith("writing_")) return w.taskTypes.includes("write_email") ? "write_email" : "write_academic_discussion";
  return w.taskTypes.includes("read_academic_passage") ? "read_academic_passage" : "read_daily_life";
}
