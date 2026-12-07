"use client";
import type { CefrLevel, Section, TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";

export interface BankItem {
  id: string;
  task_type: TaskType;
  section: Section;
  cefr_level: CefrLevel;
  difficulty: number;
  content: unknown;
  answer_key: unknown;
  explanation: unknown;
}

/**
 * Next practice item: a validated item of the type/level, preferring ones
 * never answered before (plan §5.5), random among candidates.
 * Returns { item: null, seenAll } when the bank has nothing left to offer.
 */
export async function fetchNextItem(
  taskType: TaskType,
  level: CefrLevel,
  exclude: string[] = [],
  /** item ids to resume first (e.g. ones with an unfinished local draft) */
  prefer: string[] = [],
): Promise<{ item: BankItem | null; unseenLeft: number; total: number }> {
  const sb = supabaseBrowser();
  const { data: ids, error } = await sb
    .from("items")
    .select("id")
    .eq("task_type", taskType)
    .eq("cefr_level", level)
    .eq("status", "validated")
    .limit(1000);
  if (error) throw error;
  const all = (ids ?? []).map((r) => r.id as string).filter((id) => !exclude.includes(id));
  if (!all.length) return { item: null, unseenLeft: 0, total: 0 };

  const { data: seenRows } = await sb.from("responses").select("item_id").in("item_id", all);
  const seen = new Set((seenRows ?? []).map((r) => r.item_id as string));
  const unseen = all.filter((id) => !seen.has(id));
  const resume = prefer.find((id) => all.includes(id));
  const pool = unseen.length ? unseen : all;
  const pick = resume ?? pool[Math.floor(Math.random() * pool.length)];

  const { data: item, error: e2 } = await sb
    .from("items")
    .select("id, task_type, section, cefr_level, difficulty, content, answer_key, explanation")
    .eq("id", pick)
    .single();
  if (e2) throw e2;
  return { item: item as BankItem, unseenLeft: Math.max(0, unseen.length - (unseen.includes(pick) ? 1 : 0)), total: all.length };
}

export async function startAttempt(section: Section, taskType: TaskType, level: CefrLevel): Promise<string> {
  const { data, error } = await supabaseBrowser()
    .from("attempts")
    .insert({ mode: "drill", section, status: "in_progress", meta: { task_type: taskType, level } })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export interface SavedResponse {
  attemptId: string;
  item: BankItem;
  userAnswer: unknown;
  isCorrect: boolean | null;
  timeMs: number;
  scores: Record<string, unknown>;
  feedback?: unknown;
  errors?: { category: string; detail: Record<string, unknown> }[];
}

/** Stores one response and its error-log entries (plan §4.4). Returns the response id. */
export async function saveResponse(r: SavedResponse): Promise<string> {
  const sb = supabaseBrowser();
  const { data, error } = await sb
    .from("responses")
    .insert({
      attempt_id: r.attemptId,
      item_id: r.item.id,
      user_answer: r.userAnswer,
      is_correct: r.isCorrect,
      time_ms: Math.round(r.timeMs),
      scores: r.scores,
      feedback: r.feedback ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  if (r.errors?.length) {
    const { error: e2 } = await sb.from("error_log").insert(
      r.errors.map((e) => ({
        response_id: data.id,
        task_type: r.item.task_type,
        error_category: e.category,
        detail: e.detail,
      })),
    );
    if (e2) console.warn("error_log insert failed", e2);
  }
  return data.id;
}

export async function updateAttemptMeta(attemptId: string, meta: Record<string, unknown>) {
  await supabaseBrowser().from("attempts").update({ meta }).eq("id", attemptId);
}

export async function finishAttempt(attemptId: string, meta: Record<string, unknown>) {
  await supabaseBrowser()
    .from("attempts")
    .update({ status: "completed", finished_at: new Date().toISOString(), meta })
    .eq("id", attemptId);
}

/** Validated stock per task type × level, for the practice hub. */
export async function fetchStock(): Promise<Record<string, Record<string, number>>> {
  const { data } = await supabaseBrowser().from("item_stock").select("task_type, cefr_level, validated");
  const out: Record<string, Record<string, number>> = {};
  for (const r of data ?? []) (out[r.task_type] ??= {})[r.cefr_level] = Number(r.validated);
  return out;
}
