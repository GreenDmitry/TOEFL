import type { TaskType } from "@config/exam";
import type { TaskDefinition } from "../types";

// Heterogeneous registry: each entry has its own generator/blind types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTask = TaskDefinition<any, any>;
import { completeTheWords } from "./complete-the-words";
import { readAcademicPassage, readDailyLife } from "./mcq";
import { buildASentence } from "./build-a-sentence";
import { writeAcademicDiscussion, writeEmail } from "./writing";

/** Task types implemented in the bank so far (Phase 2: Reading + Writing). */
export const TASKS: Partial<Record<TaskType, AnyTask>> = {
  complete_the_words: completeTheWords,
  read_daily_life: readDailyLife,
  read_academic_passage: readAcademicPassage,
  build_a_sentence: buildASentence,
  write_email: writeEmail,
  write_academic_discussion: writeAcademicDiscussion,
};

export const PHASE2_TASK_TYPES = Object.keys(TASKS) as TaskType[];

export function taskDef(t: TaskType): AnyTask {
  const d = TASKS[t];
  if (!d) throw new Error(`Task type ${t} is not implemented yet`);
  return d;
}
