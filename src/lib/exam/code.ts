import { TASK_SPECS, type Section, type TaskType } from "@config/exam";

/**
 * Exam numbering and hashtags.
 *
 * Every exam gets a permanent code per kind — FULL-001, READ-002, DIAG-001 … —
 * assigned when it is created and never reused (archiving keeps the number).
 * Hashtags are derived from what the exam contains, so they stay correct after a rename.
 */
export type ExamKind = "FULL" | "READ" | "LISTEN" | "WRITE" | "SPEAK" | "DIAG" | "MIX";

const SECTION_KIND: Record<Section, ExamKind> = { reading: "READ", listening: "LISTEN", writing: "WRITE", speaking: "SPEAK" };
const SECTION_ORDER: Section[] = ["reading", "listening", "writing", "speaking"];

/** The fields of an exam row that decide its kind and tags. */
export interface ExamShape {
  scope: string;
  difficulty: string;
  timed: boolean;
  structure: { slots: { section: Section; taskType: TaskType }[] };
  options?: { diagnostic?: boolean; code?: string; seq?: number; copy_of?: string } | null;
}

export function examSections(e: ExamShape): Section[] {
  const s = new Set(e.structure.slots.map((x) => x.section));
  return SECTION_ORDER.filter((x) => s.has(x));
}

export function examKind(e: ExamShape): ExamKind {
  if (e.options?.diagnostic) return "DIAG";
  if (e.scope === "full") return "FULL";
  const secs = examSections(e);
  return secs.length === 1 ? SECTION_KIND[secs[0]] : "MIX";
}

export const formatCode = (kind: ExamKind, seq: number) => `${kind}-${String(seq).padStart(3, "0")}`;

/** Next number for this kind: one past the highest ever used (archived exams included). */
export function nextSeq(kind: ExamKind, existing: { options?: ExamShape["options"] }[]): number {
  let max = 0;
  for (const e of existing) {
    const c = e.options?.code;
    if (c?.startsWith(`${kind}-`)) max = Math.max(max, e.options?.seq ?? (Number(c.slice(kind.length + 1)) || 0));
  }
  return max + 1;
}

/**
 * Codes for exams created before numbering existed: numbered per kind in creation order,
 * after any number already taken.
 */
export function backfillCodes<T extends ExamShape & { id: string; created_at: string }>(exams: T[]): { id: string; code: string; seq: number }[] {
  const out: { id: string; code: string; seq: number }[] = [];
  const taken = exams.filter((e) => e.options?.code);
  const pending = exams.filter((e) => !e.options?.code).sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const e of pending) {
    const kind = examKind(e);
    const seq = nextSeq(kind, [...taken, ...out.map((o) => ({ options: { code: o.code, seq: o.seq } }))]);
    out.push({ id: e.id, code: formatCode(kind, seq), seq });
  }
  return out;
}

/** #slug for a task type: read_daily_life → #read-daily-life */
const taskTag = (t: TaskType) => `#${t.replace(/_/g, "-")}`;

/** Hashtags in a fixed order: kind, sections, task types (narrow exams), level, timing, origin. */
export function examTags(e: ExamShape): string[] {
  const tags: string[] = [];
  const kind = examKind(e);
  if (kind === "FULL") tags.push("#full");
  if (kind === "DIAG") tags.push("#diagnostic");
  if (kind === "MIX") tags.push("#mixed");
  for (const s of examSections(e)) tags.push(`#${s}`);
  if (e.scope === "task_type" || e.scope === "custom") {
    if (kind !== "DIAG") for (const t of new Set(e.structure.slots.map((x) => x.taskType))) if (TASK_SPECS[t]) tags.push(taskTag(t));
  }
  tags.push(e.difficulty === "adaptive" ? "#adaptive" : `#${e.difficulty.toLowerCase()}`);
  tags.push(e.timed ? "#timed" : "#untimed");
  if (e.options?.copy_of) tags.push("#fresh-copy");
  return tags;
}
