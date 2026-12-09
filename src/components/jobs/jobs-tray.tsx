"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { TASK_SPECS } from "@config/exam";
import { useJobs, type GenJob } from "./jobs-provider";

/** Floating tray: generation jobs running in the background + "ready" toasts. */
export function JobsTray() {
  const { jobs, dismiss, clearFinished } = useJobs();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<GenJob | null>(null);
  const seen = useRef(new Set<string>());

  // toast once per finished job (unless the user is already on its session page)
  useEffect(() => {
    for (const j of jobs) {
      if (j.status !== "done" || seen.current.has(j.id)) continue;
      seen.current.add(j.id);
      if (j.finishedAt && Date.now() - j.finishedAt < 10_000 && !path.startsWith(`/practice/${j.taskType}`)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- announce a finished background job
        setToast(j);
      }
    }
  }, [jobs, path]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  const active = jobs.filter((j) => j.status === "queued" || j.status === "running");
  const finished = jobs.filter((j) => j.status === "done" || j.status === "failed");
  if (!jobs.length && !toast) return null;

  return (
    <div className="fixed bottom-24 right-4 z-40 flex w-[min(22rem,calc(100vw-2rem))] flex-col items-end gap-2 lg:bottom-6">
      {toast && (
        <div role="status" className="shadow-card w-full rounded-2xl border border-good/40 bg-surface p-3 text-sm">
          <p className="font-medium">Your new exercise is ready</p>
          <p className="text-xs text-muted">
            {TASK_SPECS[toast.taskType].label} · {toast.level}
          </p>
          <div className="mt-2 flex gap-2">
            <Link href={`/practice/${toast.taskType}?item=${toast.itemId}`} onClick={() => setToast(null)} className="text-sm font-semibold text-accent hover:underline">
              Open
            </Link>
            <button className="text-sm text-muted" onClick={() => setToast(null)}>
              Later
            </button>
          </div>
        </div>
      )}
      {open && jobs.length > 0 && (
        <div className="shadow-card w-full rounded-2xl border border-border bg-surface p-3 text-sm">
          <div className="mb-2 flex items-center justify-between">
            <p className="font-semibold">Generated exercises</p>
            {finished.length > 0 && (
              <button className="text-xs text-muted hover:text-fg" onClick={clearFinished}>
                Clear finished
              </button>
            )}
          </div>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {[...jobs].reverse().map((j) => (
              <li key={j.id} className="flex items-center gap-2">
                <span
                  className={`size-2 shrink-0 rounded-full ${
                    j.status === "done" ? "bg-good" : j.status === "failed" ? "bg-bad" : j.status === "running" ? "animate-pulse bg-accent" : "bg-border"
                  }`}
                />
                <span className="min-w-0 flex-1 truncate">
                  {TASK_SPECS[j.taskType].label} · {j.level}
                  {j.status === "failed" && <span className="block truncate text-xs text-bad">{j.message}</span>}
                </span>
                {j.status === "done" && j.itemId ? (
                  <Link href={`/practice/${j.taskType}?item=${j.itemId}`} className="text-xs font-semibold text-accent hover:underline" onClick={() => setOpen(false)}>
                    Open
                  </Link>
                ) : j.status === "running" ? (
                  <span className="text-xs text-muted">{j.tries ? "retrying…" : "working…"}</span>
                ) : j.status === "queued" ? (
                  <span className="text-xs text-muted">queued</span>
                ) : (
                  <button aria-label="Dismiss" className="text-xs text-muted" onClick={() => dismiss(j.id)}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {jobs.length > 0 && (
        <button
          onClick={() => setOpen((o) => !o)}
          className="shadow-card flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-sm font-medium"
          aria-expanded={open}
        >
          {active.length ? (
            <>
              <span className="size-3.5 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
              Generating {active.length}…
            </>
          ) : (
            <>
              <span className="size-2 rounded-full bg-good" />
              {finished.filter((j) => j.status === "done").length} ready
            </>
          )}
        </button>
      )}
    </div>
  );
}
