"use client";
import { useSyncExternalStore } from "react";
import type { TaskType } from "@config/exam";
import { TASK_GUIDES } from "@config/task-guides";

const KEY = "task-guide-open";
const subscribe = (cb: () => void) => {
  window.addEventListener("task-guide", cb);
  return () => window.removeEventListener("task-guide", cb);
};
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

/** Collapsible "About this task" note (remembers whether you keep it open). */
export function TaskGuide({ taskType }: { taskType: TaskType }) {
  const g = TASK_GUIDES[taskType];
  const open = useSyncExternalStore(subscribe, read, () => false);
  if (!g) return null;
  return (
    <details
      open={open}
      onToggle={(e) => {
        const now = (e.currentTarget as HTMLDetailsElement).open;
        if (now === open) return;
        try {
          localStorage.setItem(KEY, now ? "1" : "0");
          window.dispatchEvent(new Event("task-guide"));
        } catch {}
      }}
      className="group mb-4 rounded-xl border border-border bg-surface text-sm"
      data-no-lookup
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-muted hover:text-fg">
        <span className="grid size-5 place-items-center rounded-full bg-accent-soft text-[11px] font-bold text-accent">i</span>
        <span className="font-medium">About this task</span>
        <span className="ml-auto text-xs transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-2 border-t border-border px-4 py-3">
        <p>{g.what}</p>
        <p className="text-muted">
          <span className="font-medium text-fg">Scoring:</span> {g.scoring}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          {g.tips.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
