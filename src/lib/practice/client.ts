"use client";
import type { CefrLevel, Section, TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { focusSpec } from "@config/focus";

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
  /** weak-spot category: only items that train it, most relevant first */
  focus?: string | null,
  /** the user agreed to practise already-used items (random) when no untouched ones are left */
  allowSeen = false,
  /** Auto level: prefer items whose difficulty is nearest this target (Elo) */
  targetDifficulty?: number,
): Promise<NextItemResult> {
  const sb = supabaseBrowser();
  const spec = focusSpec(focus);
  const { data: rows, error } = await sb
    .from("items")
    .select(spec ? "id, task_type, content, explanation, difficulty" : "id, difficulty")
    .eq("task_type", taskType)
    .eq("cefr_level", level)
    .eq("status", "validated")
    .limit(1000);
  if (error) throw error;
  type Row = { id: string; task_type: string; content: unknown; explanation: unknown; difficulty: number };
  const relevance = new Map<string, number>();
  let list = (rows ?? []) as unknown as Row[];
  if (spec) {
    list = list.filter((r) => {
      const sc = spec.score(r);
      relevance.set(r.id, sc);
      return sc >= spec.minScore;
    });
  }
  const all = list.map((r) => r.id).filter((id) => !exclude.includes(id));
  if (!all.length) return { item: null, unseenLeft: 0, total: 0, usedAvailable: 0 };

  const { data: seenRows } = await sb
    .from("responses")
    .select("item_id, is_correct, created_at")
    .in("item_id", all)
    .order("created_at", { ascending: true });
  const seen = new Set((seenRows ?? []).map((r) => r.item_id as string));
  // last result per item (ordered ascending, so the last write wins)
  const lastCorrect = new Map<string, boolean | null>();
  for (const r of seenRows ?? []) lastCorrect.set(r.item_id as string, r.is_correct as boolean | null);
  const unseen = all.filter((id) => !seen.has(id));
  const resume = prefer.find((id) => all.includes(id));
  // Focused drills: new items first, then items answered wrongly last time (mistake review);
  // never items already solved correctly.
  const missed = all.filter((id) => seen.has(id) && lastCorrect.get(id) === false);
  // Without focus: untouched items only — when none are left the UI asks whether to
  // generate a new one or reuse a used one (allowSeen).
  const pool = spec
    ? unseen.length
      ? unseen
      : missed.length
        ? missed
        : allowSeen
          ? all
          : []
    : unseen.length
      ? unseen
      : allowSeen
        ? all
        : [];
  if (!resume && !pool.length) return { item: null, unseenLeft: 0, total: all.length, usedAvailable: all.length };
  // Focus: random among the most relevant third; Auto level: random among the 3 nearest the target
  // difficulty; otherwise uniform random.
  const diff = new Map(list.map((r) => [r.id, Number(r.difficulty) || 0]));
  const ranked = spec
    ? [...pool].sort((a, b) => (relevance.get(b) ?? 0) - (relevance.get(a) ?? 0))
    : targetDifficulty !== undefined
      ? [...pool].sort((a, b) => Math.abs(diff.get(a)! - targetDifficulty) - Math.abs(diff.get(b)! - targetDifficulty))
      : pool;
  const top = spec ? ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 3))) : targetDifficulty !== undefined ? ranked.slice(0, 3) : ranked;
  const pick = resume ?? top[Math.floor(Math.random() * top.length)];

  const { data: item, error: e2 } = await sb
    .from("items")
    .select("id, task_type, section, cefr_level, difficulty, content, answer_key, explanation")
    .eq("id", pick)
    .single();
  if (e2) throw e2;
  return {
    item: item as BankItem,
    unseenLeft: Math.max(0, unseen.length - (unseen.includes(pick) ? 1 : 0)),
    total: all.length,
    usedAvailable: all.length - unseen.length,
  };
}

export interface NextItemResult {
  item: BankItem | null;
  /** untouched items still available after this one */
  unseenLeft: number;
  total: number;
  /** already-used items that could be practised again */
  usedAvailable: number;
}

/** One specific validated item (e.g. just generated on demand). */
export async function fetchItemById(id: string): Promise<BankItem | null> {
  const { data } = await supabaseBrowser()
    .from("items")
    .select("id, task_type, section, cefr_level, difficulty, content, answer_key, explanation")
    .eq("id", id)
    .eq("status", "validated")
    .maybeSingle();
  return (data as BankItem | null) ?? null;
}

export interface GenerateRequest {
  taskType: TaskType;
  level: CefrLevel;
  topic?: string;
  focus?: string | null;
}
export type GenerateOutcome =
  | { ok: true; itemId: string; costUsd: number }
  | { ok: false; reason: "rejected" | "budget" | "not_configured" | "error" | "network"; message: string; costUsd?: number };

/** Generates ONE validated item on demand (bank budget; exempt from the bank target). */
export async function generateOnDemand(r: GenerateRequest): Promise<GenerateOutcome> {
  const res = await fetch("/api/admin/generate-batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      taskType: r.taskType,
      level: r.level,
      ...(r.topic?.trim() ? { topic: r.topic.trim() } : {}),
      ...(r.focus ? { focus: r.focus } : { force: true }),
    }),
  }).catch(() => null);
  const body = res ? await res.json().catch(() => ({})) : {};
  // the connection dropped (app sent to the background, offline): the server usually still finishes
  if (!res) return { ok: false, reason: "network", message: "Network error — check your connection." };
  if (res.status === 429 && body.error === "budget_exceeded")
    return { ok: false, reason: "budget", message: "This month's item-bank budget is used up — raise it in Settings → Limits & AI." };
  if (res.status === 503) return { ok: false, reason: "not_configured", message: "OpenAI is not configured on the server." };
  if (!res.ok) return { ok: false, reason: "error", message: body.message ?? `Generation failed (${body.error ?? res.status}).` };
  if (body.status !== "validated" || !body.itemId)
    return {
      ok: false,
      reason: "rejected",
      message: "The new exercise didn't pass the quality check, so it won't be shown. Trying again usually works.",
      costUsd: body.costUsd,
    };
  return { ok: true, itemId: body.itemId, costUsd: body.costUsd };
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

/** Session state saved on the attempt, so a practice session can be paused and resumed (any device). */
export interface SessionProgress {
  task_type: TaskType;
  level: CefrLevel;
  count: number;
  index: number;
  results: { correct: number; total: number; band?: number }[];
  current_item_id: string | null;
  used_ids: string[];
  focus?: string | null;
  allow_seen?: boolean;
  /** fixed item order (retake) */
  queue?: string[];
  batch?: string | null;
  /** Auto level (Elo) */
  auto?: boolean;
  saved_at: string;
}

export async function saveProgress(attemptId: string, p: Omit<SessionProgress, "saved_at">) {
  await supabaseBrowser()
    .from("attempts")
    .update({ progress: { ...p, saved_at: new Date().toISOString() } })
    .eq("id", attemptId);
}

export interface PausedAttempt {
  id: string;
  started_at: string;
  progress: SessionProgress;
}

/** Unfinished sessions that can be continued (newest first). */
export async function listPaused(taskType?: TaskType, limit = 5): Promise<PausedAttempt[]> {
  let q = supabaseBrowser()
    .from("attempts")
    .select("id, started_at, progress")
    .eq("status", "in_progress")
    .eq("mode", "drill")
    .not("progress->>current_item_id", "is", null)
    .order("started_at", { ascending: false })
    .limit(limit);
  if (taskType) q = q.eq("progress->>task_type", taskType);
  const { data } = await q;
  return (data ?? []) as PausedAttempt[];
}

export async function abandonAttempt(id: string) {
  await supabaseBrowser().from("attempts").update({ status: "abandoned", finished_at: new Date().toISOString() }).eq("id", id);
}

/** Deletes an attempt with its responses (error-log entries cascade). */
export async function deleteAttempt(id: string) {
  const { error } = await supabaseBrowser().from("attempts").delete().eq("id", id);
  if (error) throw error;
}

/** Items of a past attempt in the order they were answered (for a retake). */
export async function attemptItemIds(id: string): Promise<string[]> {
  const { data } = await supabaseBrowser().from("responses").select("item_id, created_at").eq("attempt_id", id).order("created_at");
  const seen = new Set<string>();
  return (data ?? []).map((r) => r.item_id as string).filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
}

/** The attempt a response points to no longer exists (deleted in History or discarded). */
export const isMissingAttempt = (e: unknown) => {
  const x = e as { code?: string; message?: string } | null;
  return x?.code === "23503" || /responses_attempt_id_fkey/.test(x?.message ?? "");
};

export async function startAttemptWithMeta(section: Section, meta: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabaseBrowser()
    .from("attempts")
    .insert({ mode: "drill", section, status: "in_progress", meta })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}
