"use client";
import type { TaskType } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { INITIAL_ABILITY, updateAbility, updateDifficulty, type AbilityState } from "./elo";
import { outcomeOf, replay } from "./skill";

export type Skills = Map<TaskType, AbilityState>;

export async function loadSkills(): Promise<Skills> {
  const { data } = await supabaseBrowser().from("skill_estimates").select("task_type, ability, uncertainty, n");
  return new Map((data ?? []).map((r) => [r.task_type as TaskType, { ability: Number(r.ability), uncertainty: Number(r.uncertainty), n: r.n }]));
}

async function save(taskType: TaskType, s: AbilityState) {
  await supabaseBrowser()
    .from("skill_estimates")
    .upsert({ task_type: taskType, ability: s.ability, uncertainty: s.uncertainty, n: s.n, updated_at: new Date().toISOString() }, { onConflict: "owner_id,task_type" });
}

/**
 * After a scored answer: move the skill estimate, and nudge the item's
 * difficulty the other way (items that keep being solved get easier ratings).
 */
export async function recordOutcome(item: { id: string; task_type: TaskType; difficulty: number }, scores: unknown) {
  const o = outcomeOf(scores);
  if (o === null) return;
  const sb = supabaseBrowser();
  const { data } = await sb.from("skill_estimates").select("ability, uncertainty, n").eq("task_type", item.task_type).maybeSingle();
  const cur: AbilityState = data ? { ability: Number(data.ability), uncertainty: Number(data.uncertainty), n: data.n } : INITIAL_ABILITY;
  const d = Number(item.difficulty) || 0;
  await Promise.all([
    save(item.task_type, updateAbility(cur, d, o)),
    sb.from("items").update({ difficulty: Math.round(updateDifficulty(d, cur.ability, o)) }).eq("id", item.id),
  ]);
}

/** First run: build the estimates from everything already answered (History). */
export async function backfillSkills(): Promise<Skills> {
  const existing = await loadSkills();
  if (existing.size) return existing;
  const { data } = await supabaseBrowser()
    .from("responses")
    .select("scores, created_at, item:items(task_type, difficulty)")
    .order("created_at", { ascending: true })
    .limit(10_000);
  const evidence = (data ?? []).flatMap((r) => {
    const it = r.item as unknown as { task_type: TaskType; difficulty: number } | null;
    return it ? [{ taskType: it.task_type, difficulty: it.difficulty, scores: r.scores }] : [];
  });
  const skills = replay(evidence);
  await Promise.all([...skills].map(([t, s]) => save(t, s)));
  return skills;
}
