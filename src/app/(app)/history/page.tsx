"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TASK_SPECS, type TaskType } from "@config/exam";
import { listAttempts, type AttemptRow } from "@/lib/practice/history";
import { Card, PageHeader, inputClass } from "@/components/ui";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Test History (plan §5.8): every attempt, filterable by task type. */
export default function HistoryPage() {
  const [rows, setRows] = useState<AttemptRow[] | null>(null);
  const [filter, setFilter] = useState<string>("all");
  useEffect(() => {
    listAttempts().then(setRows).catch(() => setRows([]));
  }, []);
  const types = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.meta.task_type).filter(Boolean))] as TaskType[],
    [rows],
  );
  const shown = (rows ?? []).filter((r) => filter === "all" || r.meta.task_type === filter);

  return (
    <>
      <PageHeader
        title="History"
        subtitle="Every session is kept — open one to see the questions, your answers and the explanations"
        action={
          types.length > 1 && (
            <select className={`${inputClass} w-auto`} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by task type">
              <option value="all">All task types</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {TASK_SPECS[t].label}
                </option>
              ))}
            </select>
          )
        }
      />
      {!rows ? (
        <div className="h-32 animate-pulse rounded-xl bg-surface-2" />
      ) : shown.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            No sessions yet. <Link href="/practice" className="text-accent hover:underline">Start practising →</Link>
          </p>
        </Card>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {shown.map((r) => {
            const m = r.meta;
            const result =
              typeof m.band === "number"
                ? `Band ${m.band.toFixed(1)}`
                : m.total
                  ? `${m.correct}/${m.total} · ${Math.round(((m.correct ?? 0) / m.total) * 100)}%`
                  : "—";
            return (
              <li key={r.id}>
                <Link href={`/history/view?id=${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-2">
                  <span className="w-40 text-sm text-muted">{when(r.started_at)}</span>
                  <span className="flex-1 font-medium">{m.task_type ? TASK_SPECS[m.task_type].label : r.mode}</span>
                  <span className="text-xs text-muted">{m.level}</span>
                  <span className="text-xs capitalize text-muted">{r.mode}</span>
                  {r.status !== "completed" && <span className="text-xs text-warn">{r.status.replace("_", " ")}</span>}
                  <span className="tabular w-28 text-right text-sm">{result}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
