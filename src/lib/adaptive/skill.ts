import type { CefrLevel, TaskType } from "@config/exam";
import { INITIAL_ABILITY, levelForAbility, pickTargetDifficulty, updateAbility, type AbilityState } from "./elo";

/**
 * Skill estimates per task type (plan §4.3), built on the Elo module:
 * every scored response moves the ability toward the evidence.
 * Pure functions here; persistence in skill-client.ts.
 */

/** 0–1 outcome of a response: share correct for objective tasks, band position for rated ones. */
export function outcomeOf(scores: unknown): number | null {
  const s = (scores ?? {}) as { correct?: number; total?: number; band?: number };
  if (typeof s.band === "number") return Math.min(1, Math.max(0, (s.band - 1) / 5));
  if (typeof s.total === "number" && s.total > 0) return Math.min(1, Math.max(0, (s.correct ?? 0) / s.total));
  return null;
}

export interface ResponseEvidence {
  taskType: TaskType;
  difficulty: number;
  scores: unknown;
}

/** Replays responses in time order (backfill from History). */
export function replay(responses: ResponseEvidence[]): Map<TaskType, AbilityState> {
  const out = new Map<TaskType, AbilityState>();
  for (const r of responses) {
    const o = outcomeOf(r.scores);
    if (o === null) continue;
    out.set(r.taskType, updateAbility(out.get(r.taskType) ?? INITIAL_ABILITY, Number(r.difficulty) || 0, o));
  }
  return out;
}

/** Few answers → the estimate is still settling. */
export const CALIBRATED_AFTER = 5;

export interface SkillView {
  level: CefrLevel;
  /** where the ability sits within B2…C2 (0–100), for a progress bar */
  position: number;
  calibrating: boolean;
}

export function viewOf(s: AbilityState): SkillView {
  return {
    level: levelForAbility(s.ability),
    position: Math.round(Math.min(100, Math.max(0, ((s.ability + 300) / 600) * 100))),
    calibrating: s.n < CALIBRATED_AFTER,
  };
}

/**
 * Auto level for a drill: aim at ~70 % expected success. Returns the level
 * whose items sit nearest the target and the target difficulty itself.
 */
export function autoTarget(s: AbilityState | undefined): { level: CefrLevel; difficulty: number } {
  const target = pickTargetDifficulty((s ?? INITIAL_ABILITY).ability);
  return { level: levelForAbility(target), difficulty: target };
}
