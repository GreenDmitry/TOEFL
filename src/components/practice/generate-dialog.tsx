"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CEFR_LEVELS, SECTION_SPECS, TASK_SPECS, type CefrLevel, type Section, type TaskType } from "@config/exam";
import { focusTaskType } from "@config/focus";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { useJobs } from "../jobs/jobs-provider";
import { weakSpots } from "@/lib/practice/history";
import { buttonClass, inputClass } from "../ui";
import { GenerateProgress } from "./generate-progress";

/** "Auto": the section's task type with the most recent mistakes; otherwise a random one. */
async function weakestTaskType(types: TaskType[]): Promise<{ type: TaskType; reason: string }> {
  try {
    const ws = await weakSpots();
    const score = new Map<TaskType, number>();
    for (const w of ws) {
      const t = focusTaskType(w.category, w.taskTypes);
      if (types.includes(t)) score.set(t, (score.get(t) ?? 0) + w.last7 * 2 + w.total);
    }
    const best = [...score.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) return { type: best[0], reason: "most of your recent mistakes" };
  } catch {
    /* fall through */
  }
  return { type: types[Math.floor(Math.random() * types.length)], reason: "no mistakes logged yet — picked at random" };
}

/**
 * Generate an exercise on demand (any section): task type or Auto, level,
 * optional topic. The new item is validated like every bank item, saved to
 * the bank, and opened right away.
 */
export function GenerateDialog({ section, onClose }: { section: Section; onClose: () => void }) {
  const router = useRouter();
  const types = PHASE2_TASK_TYPES.filter((t) => TASK_SPECS[t].section === section);
  const [type, setType] = useState<TaskType | "auto">("auto");
  const [level, setLevel] = useState<CefrLevel>("C1");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(1);
  const [batchId, setBatchId] = useState<string | null>(null);
  const jobs = useJobs();
  const batch = jobs.batch(batchId);
  const firstDone = batch.find((j) => j.status === "done" && j.itemId);
  const allFailed = batch.length > 0 && batch.every((j) => j.status === "failed");
  const [state, setState] = useState<"form" | "running" | "failed">("form");
  const [message, setMessage] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const first = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, state]);

  // open the session as soon as the first exercise of the batch is ready
  useEffect(() => {
    if (!firstDone || !batchId) return;
    router.push(`/practice/${firstDone.taskType}?item=${firstDone.itemId}&batch=${batchId}&n=${batch.length}`);
  }, [firstDone, batchId, batch.length, router]);
  useEffect(() => {
    if (!allFailed) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- surface the failure from the background jobs
    setMessage(batch[0]?.message ?? "Generation failed.");
    setState("failed");
    setBatchId(null);
  }, [allFailed, batch]);

  const run = async () => {
    setState("running");
    setMessage(null);
    let t: TaskType;
    if (type === "auto") {
      const w = await weakestTaskType(types);
      t = w.type;
      setChosen(`${TASK_SPECS[t].label} (${w.reason})`);
    } else {
      t = type;
      setChosen(TASK_SPECS[t].label);
    }
    // runs in the background: the user may close this dialog or change pages
    setBatchId(jobs.enqueue({ taskType: t, level, topic }, count));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gen-title"
        onClick={(e) => e.stopPropagation()}
        className="pb-safe w-full max-w-md rounded-t-3xl border border-border bg-surface p-6 shadow-2xl sm:rounded-3xl"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{SECTION_SPECS[section].label}</p>
        <h2 id="gen-title" className="mb-5 text-xl font-semibold tracking-tight">
          Generate a new exercise
        </h2>

        {state === "running" ? (
          <div className="space-y-4">
            {chosen && (
              <p className="text-sm">
                {chosen}
                {count > 1 ? ` · ${count} exercises (the first opens as soon as it's ready)` : ""}
              </p>
            )}
            <GenerateProgress audio={section === "listening" || section === "speaking"} />
            <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
              <span>You can leave this page — generation continues and you&apos;ll get a notification.</span>
              <button className={buttonClass.ghost} onClick={onClose}>
                Hide
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <label className="grid gap-1.5 text-sm">
              Task type
              <select ref={first} className={inputClass} value={type} onChange={(e) => setType(e.target.value as TaskType | "auto")}>
                <option value="auto">Auto — my weakest task type</option>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {TASK_SPECS[t].label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-1.5 text-sm">
              Level
              <div role="radiogroup" aria-label="Level" className="grid grid-cols-3 rounded-xl border border-border bg-surface-2 p-1">
                {CEFR_LEVELS.map((l) => (
                  <button
                    key={l}
                    role="radio"
                    aria-checked={level === l}
                    onClick={() => setLevel(l)}
                    className={`rounded-lg py-2 text-sm ${level === l ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <label className="grid gap-1.5 text-sm">
              How many exercises
              <select className={inputClass} value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span>
                Topic <span className="text-muted">(optional)</span>
              </span>
              <input
                className={inputClass}
                value={topic}
                maxLength={80}
                placeholder="e.g. volcanoes, campus housing, jazz history"
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && run()}
              />
            </label>
            {message && <p className="rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{message}</p>}
            <p className="text-xs text-muted">
              Checked by a second AI before you see it · about 15–90 s each, 2 at a time · charged to the item-bank budget
            </p>
            <div className="flex gap-3">
              <button className={`${buttonClass.primary} flex-1`} onClick={run}>
                {state === "failed" ? "Try again" : "Generate"}
              </button>
              <button className={buttonClass.secondary} onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
