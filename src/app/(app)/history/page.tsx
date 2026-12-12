"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SECTION_SPECS, TASK_SPECS, type TaskType } from "@config/exam";
import { listAttempts, type AttemptRow } from "@/lib/practice/history";
import { deleteAttempt } from "@/lib/practice/client";
import { focusSpec } from "@config/focus";
import { Card, PageHeader, Pill, SECTION_STYLE, buttonClass, inputClass } from "@/components/ui";
import { Icon } from "@/components/icons";
import { supabaseBrowser } from "@/lib/supabase/client";

type Row = AttemptRow & { progress?: { current_item_id?: string | null } };
const PAGE = 30;

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
function dayLabel(iso: string, today: Date) {
  const d = new Date(iso);
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

/** Test History (plan §5.8): every attempt, grouped by day; review, continue, retake (as a new attempt) or delete. */
export default function HistoryPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shownCount, setShownCount] = useState(PAGE);
  const [today, setToday] = useState<Date | null>(null);
  /** exam id → code (FULL-003 …), for attempts started before codes existed */
  const [codes, setCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    void supabaseBrowser()
      .from("exams")
      .select("id, options")
      .then(({ data }) => setCodes(Object.fromEntries((data ?? []).filter((e) => e.options?.code).map((e) => [e.id, e.options.code as string]))));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the date is read in the browser
    setToday(new Date());
    listAttempts(500).then(setRows).catch(() => setRows([]));
  }, []);
  const types = useMemo(() => [...new Set((rows ?? []).map((r) => r.meta.task_type).filter(Boolean))] as TaskType[], [rows]);
  const filtered = (rows ?? []).filter((r) => filter === "all" || r.meta.task_type === filter);
  const shown = filtered.slice(0, shownCount);
  const groups = useMemo(() => {
    const out: { day: string; rows: Row[] }[] = [];
    if (!today) return out;
    for (const r of shown) {
      const d = dayLabel(r.started_at, today);
      if (out.at(-1)?.day !== d) out.push({ day: d, rows: [] });
      out.at(-1)!.rows.push(r);
    }
    return out;
  }, [shown, today]);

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
      <PageHeader title="History" subtitle="Review a session, continue a paused one, retake it as a new attempt, or delete it" />
      {types.length > 1 && (
        <select
          className={`${inputClass} mb-4 sm:w-72`}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setShownCount(PAGE);
          }}
          aria-label="Filter by task type"
        >
          <option value="all">All task types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {TASK_SPECS[t].label}
            </option>
          ))}
        </select>
      )}
      {!rows || !today ? (
        <div className="h-32 animate-pulse rounded-2xl bg-surface-2" />
      ) : filtered.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            No sessions yet.{" "}
            <Link href="/practice" className="text-accent hover:underline">
              Start practising →
            </Link>
          </p>
        </Card>
      ) : (
        <div className="space-y-5">
          {groups.map((g) => (
            <section key={g.day}>
              <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted">{g.day}</h2>
              <ul className="shadow-card divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                {g.rows.map((r) => {
                  const m = r.meta as AttemptRow["meta"] & { focus?: string; retake_of?: string; auto?: boolean };
                  const t = m.task_type;
                  const section = t ? TASK_SPECS[t].section : r.section;
                  const st = section ? SECTION_STYLE[section as keyof typeof SECTION_STYLE] : null;
                  const result =
                    typeof m.band === "number" ? `Band ${m.band.toFixed(1)}` : m.total ? `${m.correct}/${m.total}` : null;
                  const pct = !m.band && m.total ? Math.round(((m.correct ?? 0) / m.total) * 100) : null;
                  const exam = (r.meta as { kind?: string }).kind === "exam" ? (r.meta as { title?: string; code?: string; exam_id?: string }) : null;
                  const code = exam ? (exam.code ?? codes[exam.exam_id ?? ""]) : undefined;
                  const canContinue = r.status === "in_progress" && (!!exam || !!r.progress?.current_item_id);
                  const viewHref = exam ? (r.status === "completed" ? `/exams/report?id=${r.id}` : `/exams/run?id=${r.id}`) : `/history/view?id=${r.id}`;
                  const answered = (m.items ?? 0) > 0;
                  return (
                    <li key={r.id} className="px-4 py-3">
                      <Link href={viewHref} className="flex items-start gap-3 active:opacity-70">
                        {exam && (
                          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                            <Icon name="exam" className="size-[18px]" />
                          </span>
                        )}
                        {!exam && st && (
                          <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${st.soft} ${st.text}`}>
                            <Icon name={st.icon} className="size-[18px]" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{exam ? `${code ? `${code} · ` : ""}${exam.title}` : t ? TASK_SPECS[t].label : (section && SECTION_SPECS[section as keyof typeof SECTION_SPECS]?.label) || r.mode}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                            {time(r.started_at)}
                            {exam ? ` · ${r.mode === "diagnostic" ? "diagnostic" : "exam"}` : ` · ${m.auto ? "Auto" : m.level}`}
                            {focusSpec(m.focus) && <Pill>{focusSpec(m.focus)!.label}</Pill>}
                            {m.retake_of && <Pill tone="muted">retake</Pill>}
                            {r.status === "in_progress" && <Pill tone="muted">{canContinue ? "paused" : "unfinished"}</Pill>}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          {result && <span className="tabular block text-sm font-semibold">{result}</span>}
                          {pct !== null && <span className="tabular text-xs text-muted">{pct}%</span>}
                        </span>
                      </Link>
                      <div className="mt-2 flex items-center gap-1 pl-12">
                        {canContinue && exam && (
                          <Link href={`/exams/run?id=${r.id}`} className={`${buttonClass.primary} px-3 py-1.5 text-xs`}>
                            Continue
                          </Link>
                        )}
                        {canContinue && !exam && t && (
                          <Link href={`/practice/${t}?resume=${r.id}`} className={`${buttonClass.primary} px-3 py-1.5 text-xs`}>
                            Continue
                          </Link>
                        )}
                        <Link href={exam && r.status === "completed" ? `/exams/report?id=${r.id}` : `/history/view?id=${r.id}`} className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`}>
                          {exam && r.status === "completed" ? "Report" : "Review"}
                        </Link>
                        {answered && t && (
                          <Link href={`/practice/${t}?retake=${r.id}`} className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`} title="Same exercises, saved as a new attempt">
                            Retake
                          </Link>
                        )}
                        <span className="ml-auto">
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
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {filtered.length > shownCount && (
            <button className={`${buttonClass.secondary} w-full`} onClick={() => setShownCount((n) => n + PAGE)}>
              Show more ({filtered.length - shownCount} older)
            </button>
          )}
        </div>
      )}
      <p className="mt-4 text-xs text-muted">Deleting a session also removes its answers and the mistakes it added to Weak spots. A retake never changes the original.</p>
    </>
  );
}
