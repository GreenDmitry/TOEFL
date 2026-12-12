"use client";
import { SECTION_SPECS, TASK_SPECS, type Section, type TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { moduleItems, modulesOf, sectionsOf, type ExamAnswer, type ExamStructure } from "./flow";

type ItemLike = { id: string; task_type: string; difficulty: number; content: unknown };

/** Questions a task counts for (unanswered tasks score 0 of this). */
export function questionsOf(item: ItemLike): number {
  const c = (item.content ?? {}) as { questions?: unknown[]; segments?: { type: string }[] };
  if (item.task_type === "complete_the_words") return (c.segments ?? []).filter((s) => s.type === "blank").length || 10;
  if (item.task_type === "build_a_sentence") return 1;
  if (Array.isArray(c.questions)) return c.questions.length;
  return 0; // rated tasks
}

const RATED: TaskType[] = ["write_email", "write_academic_discussion", "take_an_interview", "listen_and_repeat"];

/** Items actually served: module 1 + the module-2 route taken (or the base module 2). */
export function playedItems(s: ExamStructure, routes: Partial<Record<Section, "harder" | "easier">>): { itemId: string; section: Section; module: 1 | 2 }[] {
  return sectionsOf(s).flatMap((section) =>
    modulesOf(s, section).flatMap((m) => moduleItems(s, section, m, routes[section]).map((itemId) => ({ itemId, section, module: m }))),
  );
}

interface ResponseRow {
  id: string;
  item_id: string;
  scores: Record<string, unknown> | null;
}

/** Answers for the report; tasks never answered (time ran out) count as 0 / band 1. */
export function collectAnswers(
  s: ExamStructure,
  routes: Partial<Record<Section, "harder" | "easier">>,
  items: Map<string, ItemLike>,
  responses: ResponseRow[],
): ExamAnswer[] {
  const byItem = new Map(responses.map((r) => [r.item_id, r]));
  return playedItems(s, routes).flatMap(({ itemId, section, module }) => {
    const it = items.get(itemId);
    if (!it) return [];
    const t = it.task_type as TaskType;
    const sc = (byItem.get(itemId)?.scores ?? null) as { correct?: number; total?: number; band?: number; pending?: boolean } | null;
    const base = { itemId, taskType: t, section, module, difficulty: Number(it.difficulty) || 0 };
    if (RATED.includes(t)) {
      if (sc?.pending) return [{ ...base, correct: 0, total: 0 }]; // still being rated
      return [{ ...base, correct: 0, total: 0, band: typeof sc?.band === "number" ? sc.band : 1 }];
    }
    const total = questionsOf(it);
    return [{ ...base, correct: sc ? Number(sc.correct ?? 0) : 0, total: sc && typeof sc.total === "number" ? sc.total : total }];
  });
}

/** Rates writing/interview answers that were submitted during the exam. Returns how many are still pending. */
export async function ratePending(responses: (ResponseRow & { user_answer: unknown; item: ItemLike })[]): Promise<number> {
  const sb = supabaseBrowser();
  const pending = responses.filter((r) => (r.scores as { pending?: boolean } | null)?.pending);
  await Promise.all(
    pending.map(async (r) => {
      const t = r.item.task_type;
      let res: Response | null = null;
      if (t === "write_email" || t === "write_academic_discussion") {
        res = await fetch("/api/writing/score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId: r.item.id, response: (r.user_answer as { text?: string })?.text ?? "" }),
        }).catch(() => null);
        if (res?.status === 422) {
          // too short to rate: lowest band
          await sb.from("responses").update({ scores: { band: 1, note: "too short to rate" } }).eq("id", r.id);
          return;
        }
      } else if (t === "take_an_interview") {
        res = await fetch("/api/speaking/score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId: r.item.id, answers: (r.scores as { answers?: unknown[] }).answers ?? [] }),
        }).catch(() => null);
      }
      if (!res?.ok) return;
      const body = await res.json();
      const delivery = (r as { feedback?: { delivery?: unknown } }).feedback?.delivery;
      await sb
        .from("responses")
        .update({
          scores: t === "take_an_interview" ? { band: body.band, components: body.components } : { band: body.band, runs: body.runs, subscores: body.subscores },
          feedback: t === "take_an_interview" ? { ...body, delivery } : body,
        })
        .eq("id", r.id);
    }),
  );
  if (!pending.length) return 0;
  const { count } = await sb
    .from("responses")
    .select("id", { count: "exact", head: true })
    .in("id", pending.map((p) => p.id))
    .contains("scores", { pending: true });
  return count ?? 0;
}

export const sectionLabel = (s: Section) => SECTION_SPECS[s].label;
export const taskLabel = (t: string) => TASK_SPECS[t as TaskType]?.label ?? t;
