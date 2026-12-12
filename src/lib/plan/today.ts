import { SECTION_ORDER, SECTION_SPECS, TASK_SPECS, taskTypesForSection, type Section, type TaskType } from "@config/exam";

/**
 * Today's plan (pure): fits the minutes per day with vocabulary review,
 * a weak-spot drill, practice on the weakest section, and regular exams that
 * get more frequent as the test date approaches.
 */
export interface PlanInput {
  minutes: number;
  daysLeft: number | null;
  target: number;
  predicted: Partial<Record<Section, number>>;
  /** ability per task type (higher = stronger); unpractised types are missing */
  ability: Partial<Record<TaskType, number>>;
  weak: { label: string; href: string }[];
  vocabDue: number;
  daysSinceExam: number | null;
  done: { taskTypes: TaskType[]; vocab: boolean; exam: boolean; drill: boolean };
}

export interface PlanBlock {
  id: string;
  title: string;
  detail: string;
  minutes: number;
  href: string;
  done: boolean;
}

/** Exams every 7 days; every 4 days in the last month; every 2 in the last 10 days. */
export function examEvery(daysLeft: number | null): number {
  if (daysLeft === null || daysLeft > 30) return 7;
  return daysLeft > 10 ? 4 : 2;
}

export function weakestSection(input: Pick<PlanInput, "predicted" | "target">): Section {
  // the largest gap to the target; never-practised sections count as the biggest gap
  return [...SECTION_ORDER].sort((a, b) => (input.target - (input.predicted[b] ?? 0)) - (input.target - (input.predicted[a] ?? 0)))[0];
}

export function planToday(input: PlanInput): PlanBlock[] {
  const blocks: PlanBlock[] = [];
  let left = Math.max(10, input.minutes);
  const add = (b: PlanBlock) => {
    blocks.push(b);
    left -= b.minutes;
  };

  if (input.vocabDue > 0) {
    const m = Math.min(10, Math.max(5, Math.ceil(input.vocabDue / 3)));
    add({ id: "vocab", title: "Vocabulary review", detail: `${input.vocabDue} word${input.vocabDue === 1 ? "" : "s"} due`, minutes: m, href: "/vocab", done: input.done.vocab });
  }

  const examDue = input.daysLeft === null || input.daysLeft > 0 ? input.daysSinceExam === null || input.daysSinceExam >= examEvery(input.daysLeft) : false;
  const weakSec = weakestSection(input);
  if (examDue && left >= 25) {
    const full = left >= 90;
    add({
      id: "exam",
      title: full ? "Full mock exam" : `${SECTION_SPECS[weakSec].label} section test`,
      detail: full ? "All four sections, adaptive" : `Adaptive, ${SECTION_SPECS[weakSec].timeLimitSec / 60} min — your weakest section`,
      minutes: full ? 90 : Math.min(left, SECTION_SPECS[weakSec].timeLimitSec / 60),
      href: "/exams",
      done: input.done.exam,
    });
  }

  if (input.weak[0] && left >= 8) {
    add({ id: "drill", title: `Weak spot: ${input.weak[0].label}`, detail: "Targeted drill", minutes: Math.min(15, left), href: input.weak[0].href, done: input.done.drill });
  }

  if (left >= 8) {
    // the weakest task type of the weakest section (unpractised first)
    const types = taskTypesForSection(weakSec);
    const t = [...types].sort((a, b) => (input.ability[a] ?? -9999) - (input.ability[b] ?? -9999))[0];
    add({
      id: "practice",
      title: `Practise ${TASK_SPECS[t].label}`,
      detail: `${SECTION_SPECS[weakSec].label} · Auto level`,
      minutes: left,
      href: `/practice/${t}`,
      done: input.done.taskTypes.includes(t),
    });
  }
  return blocks;
}
