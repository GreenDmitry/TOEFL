"use client";
import type { TaskType } from "@config/exam";
import { focusTaskType } from "@config/focus";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { BankItem } from "./client";

export interface AttemptRow {
  id: string;
  mode: string;
  section: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  meta: { task_type?: TaskType; level?: string; items?: number; correct?: number; total?: number; band?: number; focus?: string; retake_of?: string };
  progress?: { current_item_id?: string | null; index?: number; count?: number };
}

export async function listAttempts(limit = 100): Promise<AttemptRow[]> {
  const { data, error } = await supabaseBrowser()
    .from("attempts")
    .select("id, mode, section, status, started_at, finished_at, meta, progress")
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

/** Link to a targeted drill for a weak spot: the right task type + focus on the category. */
export function drillFor(w: WeakSpot): string {
  return `/practice/${focusTaskType(w.category, w.taskTypes)}?focus=${encodeURIComponent(w.category)}`;
}

export interface SectionStat {
  section: string;
  sessions: number;
  correct: number;
  total: number;
  /** average writing band, if any scored writing */
  band: number | null;
}

/** Practice activity of the last 30 days per section + streak of consecutive practice days. */
export async function practiceStats(): Promise<{ sections: Record<string, SectionStat>; streak: number; last7: number }> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data } = await supabaseBrowser()
    .from("attempts")
    .select("section, started_at, meta")
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .limit(1000);
  const sections: Record<string, SectionStat> = {};
  const days = new Set<string>();
  let last7 = 0;
  const bands: Record<string, number[]> = {};
  for (const a of data ?? []) {
    const m = (a.meta ?? {}) as AttemptRow["meta"];
    if (!m.items) continue; // nothing answered
    const s = (sections[a.section ?? "other"] ??= { section: a.section ?? "other", sessions: 0, correct: 0, total: 0, band: null });
    s.sessions++;
    s.correct += m.correct ?? 0;
    s.total += m.total ?? 0;
    if (typeof m.band === "number") (bands[s.section] ??= []).push(m.band);
    const d = new Date(a.started_at);
    days.add(d.toDateString());
    if (Date.now() - d.getTime() < 7 * 86_400_000) last7++;
  }
  for (const [k, b] of Object.entries(bands)) sections[k].band = b.reduce((x, y) => x + y, 0) / b.length;
  // streak: consecutive days up to today (or yesterday)
  let streak = 0;
  const day = new Date();
  if (!days.has(day.toDateString())) day.setDate(day.getDate() - 1);
  while (days.has(day.toDateString())) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  return { sections, streak, last7 };
}
