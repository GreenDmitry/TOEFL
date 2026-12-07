"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TASK_SPECS, type TaskType } from "@config/exam";
import { listAttempts, type AttemptRow } from "@/lib/practice/history";
import { deleteAttempt } from "@/lib/practice/client";
import { focusSpec } from "@config/focus";
import { Card, PageHeader, Pill, buttonClass, inputClass } from "@/components/ui";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Test History (plan §5.8): every attempt; review, continue, retake (as a new attempt) or delete. */
export default function HistoryPage() {
  const [rows, setRows] = useState<(AttemptRow & { progress?: { current_item_id?: string | null } })[] | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listAttempts().then(setRows).catch(() => setRows([]));
  }, []);
  const types = useMemo(() => [...new Set((rows ?? []).map((r) => r.meta.task_type).filter(Boolean))] as TaskType[], [rows]);
  const shown = (rows ?? []).filter((r) => filter === "all" || r.meta.task_type === filter);

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await deleteAttempt(id);
      setRows((r) => r?.filter((x) => x.id !== id) ?? null);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <>
      <PageHeader
        title="History"
        subtitle="Every session is kept — review it, continue a paused one, retake it as a new attempt, or delete it"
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
        <div className="h-32 animate-pulse rounded-2xl bg-surface-2" />
      ) : shown.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            No sessions yet.{" "}
            <Link href="/practice" className="text-accent hover:underline">
              Start practising →
            </Link>
          </p>
        </Card>
      ) : (
        <ul className="shadow-card divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {shown.map((r) => {
            const m = r.meta;
            const result =
              typeof m.band === "number"
                ? `Band ${m.band.toFixed(1)}`
                : m.total
                  ? `${m.correct}/${m.total} · ${Math.round(((m.correct ?? 0) / m.total) * 100)}%`
                  : "—";
            const canContinue = r.status === "in_progress" && !!r.progress?.current_item_id;
            const answered = (m.items ?? 0) > 0;
            const t = m.task_type;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <Link href={`/history/view?id=${r.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 hover:opacity-80">
                  <span className="w-40 text-sm text-muted">{when(r.started_at)}</span>
                  <span className="font-medium">{t ? TASK_SPECS[t].label : r.mode}</span>
                  <span className="text-xs text-muted">{m.level}</span>
                  {focusSpec((m as { focus?: string }).focus) && <Pill>{focusSpec((m as { focus?: string }).focus)!.label}</Pill>}
                  {(m as { retake_of?: string }).retake_of && <Pill tone="muted">retake</Pill>}
                  {r.status === "in_progress" && <Pill tone="muted">{canContinue ? "paused" : "unfinished"}</Pill>}
                  <span className="tabular ml-auto text-sm">{result}</span>
                </Link>
                <div className="flex items-center gap-1">
                  {canContinue && t && (
                    <Link href={`/practice/${t}?resume=${r.id}`} className={`${buttonClass.primary} px-3 py-1.5 text-xs`}>
                      Continue
                    </Link>
                  )}
                  <Link href={`/history/view?id=${r.id}`} className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`}>
                    Review
                  </Link>
                  {answered && t && (
                    <Link href={`/practice/${t}?retake=${r.id}`} className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`} title="Same exercises, saved as a new attempt">
                      Retake
                    </Link>
                  )}
                  {confirm === r.id ? (
                    <span className="flex items-center gap-1 text-xs">
                      <button className="rounded-lg bg-bad px-2.5 py-1.5 font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => remove(r.id)}>
                        Delete
                      </button>
                      <button className="px-2 py-1.5 text-muted" onClick={() => setConfirm(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs hover:text-bad`} onClick={() => setConfirm(r.id)} aria-label="Delete this session">
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        Deleting a session also removes its answers and the mistakes it added to Weak spots. A retake never changes the original.
      </p>
    </>
  );
}
