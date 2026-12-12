"use client";
import { backfillCodes, examKind, formatCode, nextSeq } from "./code";
import type { CefrLevel, Section, TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { bucketKey, type AssemblyPlan, type ExamDifficulty, type ExamRequest, type Inventory, type Slot } from "./assemble";
import type { ExamAnswer, ExamStructure } from "./flow";

/** What the bank holds for the buckets an exam needs (untouched = never answered). */
export async function loadInventory(slots: Slot[]): Promise<Inventory> {
  const sb = supabaseBrowser();
  const types = [...new Set(slots.map((s) => s.taskType))];
  const levels = [...new Set(slots.map((s) => s.level))];
  // paged: the hosted API returns at most 1000 rows per request
  const items: { id: string; task_type: string; cefr_level: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from("items")
      .select("id, task_type, cefr_level")
      .in("task_type", types)
      .in("cefr_level", levels)
      .eq("status", "validated")
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    items.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const ids = items.map((i) => i.id);
  const used = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await sb.from("responses").select("item_id").in("item_id", ids.slice(i, i + 100));
    for (const r of data ?? []) used.add(r.item_id as string);
  }
  const inv: Inventory = {};
  for (const it of items) {
    const k = bucketKey(it.task_type as TaskType, it.cefr_level as CefrLevel);
    const b = (inv[k] ??= { untouched: [], used: [] });
    (used.has(it.id) ? b.used : b.untouched).push(it.id);
  }
  return inv;
}

export interface ExamRow {
  id: string;
  title: string;
  scope: ExamRequest["scope"];
  sections: Section[];
  task_types: TaskType[];
  difficulty: ExamDifficulty;
  structure: ExamStructure;
  timed: boolean;
  options: {
    strategy?: string;
    seen_items?: number;
    diagnostic?: boolean;
    time_scale?: Partial<Record<Section, number>>;
    /** permanent number, e.g. FULL-003 (see lib/exam/code.ts) */
    code?: string;
    seq?: number;
    /** code of the exam this is a fresh copy of */
    copy_of?: string;
  };
  created_at: string;
  archived: boolean;
}

export async function saveExam(o: { title: string; request: ExamRequest; plan: AssemblyPlan; timed: boolean; strategy: string; extra?: Record<string, unknown> }): Promise<string> {
  const structure: ExamStructure = {
    slots: o.plan.assignments.map((a) => ({ ...a.slot, items: a.items.map((x) => x.itemId).filter((x): x is string => !!x) })),
  };
  const sb = supabaseBrowser();
  const kind = examKind({ scope: o.request.scope, difficulty: o.request.difficulty, timed: o.timed, structure, options: o.extra ?? {} });
  const { data: all } = await sb.from("exams").select("options").limit(5000);
  const seq = nextSeq(kind, (all ?? []) as { options: ExamRow["options"] }[]);
  const { data, error } = await sb
    .from("exams")
    .insert({
      title: o.title,
      scope: o.request.scope,
      sections: o.request.sections ?? [],
      task_types: (o.request.taskTypes ?? []).map((t) => t.taskType),
      difficulty: o.request.difficulty,
      structure,
      timed: o.timed,
      options: { strategy: o.strategy, seen_items: o.plan.summary.used, ...(o.extra ?? {}), code: formatCode(kind, seq), seq },
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export async function listExams(): Promise<ExamRow[]> {
  const sb = supabaseBrowser();
  const { data } = await sb.from("exams").select("*").order("created_at", { ascending: false }).limit(1000);
  const rows = (data ?? []) as ExamRow[];
  // exams created before numbering: give them their codes once, in creation order
  const missing = backfillCodes(rows);
  for (const m of missing) {
    const row = rows.find((r) => r.id === m.id)!;
    row.options = { ...(row.options ?? {}), code: m.code, seq: m.seq };
    await sb.from("exams").update({ options: row.options }).eq("id", m.id);
  }
  return rows;
}

export async function getExam(id: string): Promise<ExamRow | null> {
  const { data } = await supabaseBrowser().from("exams").select("*").eq("id", id).maybeSingle();
  return (data as ExamRow | null) ?? null;
}

export async function updateExam(id: string, patch: Partial<Pick<ExamRow, "title" | "archived">>) {
  await supabaseBrowser().from("exams").update(patch).eq("id", id);
}

/** Saved runner state: where the learner is, routes taken, answers so far. */
export interface ExamProgress {
  kind: "exam";
  sectionIdx: number;
  module: 1 | 2;
  /** position within the current module */
  pos: number;
  routes: Partial<Record<Section, "harder" | "easier">>;
  /** ISO time each section started (timer survives a reload) */
  started: Partial<Record<Section, string>>;
  answers: ExamAnswer[];
  /** response ids still waiting for AI rating (writing/interview) */
  pending: string[];
  done: boolean;
}

export async function startExamAttempt(exam: ExamRow): Promise<string> {
  const progress: ExamProgress = { kind: "exam", sectionIdx: 0, module: 1, pos: 0, routes: {}, started: {}, answers: [], pending: [], done: false };
  const { data, error } = await supabaseBrowser()
    .from("attempts")
    .insert({
      exam_id: exam.id,
      mode: exam.options?.diagnostic ? "diagnostic" : exam.scope === "full" ? "mock" : "section",
      section: exam.sections.length === 1 ? exam.sections[0] : null,
      meta: { kind: "exam", exam_id: exam.id, code: exam.options?.code, title: exam.title, difficulty: exam.difficulty, timed: exam.timed },
      progress,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export async function loadExamAttempt(id: string) {
  const { data } = await supabaseBrowser()
    .from("attempts")
    .select("id, exam_id, status, started_at, finished_at, progress, meta, section_bands, est_band")
    .eq("id", id)
    .maybeSingle();
  return data as {
    id: string;
    exam_id: string;
    status: string;
    started_at: string;
    finished_at: string | null;
    progress: ExamProgress;
    meta: Record<string, unknown>;
    section_bands: Record<string, number> | null;
    est_band: number | null;
  } | null;
}

export async function saveExamProgress(id: string, p: ExamProgress) {
  await supabaseBrowser().from("attempts").update({ progress: p }).eq("id", id);
}

export async function finishExamAttempt(id: string, bands: Record<string, number>, overall: number | null, meta: Record<string, unknown>) {
  await supabaseBrowser()
    .from("attempts")
    .update({ status: "completed", finished_at: new Date().toISOString(), section_bands: bands, est_band: overall, meta })
    .eq("id", id);
}

export async function examAttempts(examId: string) {
  const { data } = await supabaseBrowser()
    .from("attempts")
    .select("id, status, started_at, finished_at, est_band, section_bands, progress")
    .eq("exam_id", examId)
    .order("started_at", { ascending: false });
  return data ?? [];
}

/** Items of the exam, fetched once for the runner. */
export async function loadExamItems(ids: string[]) {
  const { data } = await supabaseBrowser()
    .from("items")
    .select("id, task_type, section, cefr_level, difficulty, content, answer_key, explanation")
    .in("id", ids);
  return data ?? [];
}
