"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TASK_SPECS } from "@config/exam";
import { listPaused, type PausedAttempt } from "@/lib/practice/client";

/** "Continue where you left off" for paused practice sessions (practice hub + dashboard). */
export function PausedBanner() {
  const [rows, setRows] = useState<PausedAttempt[]>([]);
  useEffect(() => {
    listPaused(undefined, 3).then(setRows).catch(() => setRows([]));
  }, []);
  if (!rows.length) return null;
  return (
    <div className="mb-5 space-y-2">
      {rows.map((p) => (
        <Link
          key={p.id}
          href={`/practice/${p.progress.task_type}?resume=${p.id}`}
          className="shadow-card flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm transition-colors hover:border-accent"
        >
          <span className="grid size-8 place-items-center rounded-full bg-accent text-accent-fg">
            <svg viewBox="0 0 24 24" className="ml-0.5 size-4 fill-current" aria-hidden>
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
          </span>
          <span className="flex-1">
            <span className="font-semibold">Continue: {TASK_SPECS[p.progress.task_type]?.label}</span>
            <span className="block text-xs text-muted">
              Paused at item {Math.min(p.progress.index + 1, p.progress.count)} of {p.progress.count} · {p.progress.level}
            </span>
          </span>
          <span className="text-xs font-semibold text-accent">Continue →</span>
        </Link>
      ))}
    </div>
  );
}
