"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { examAttempts, listExams, startExamAttempt, updateExam, type ExamRow } from "@/lib/exam/client";
import { Card, PageHeader, Pill, buttonClass } from "../ui";
import { ExamGenerator } from "./exam-generator";

type AttemptInfo = Awaited<ReturnType<typeof examAttempts>>[number];

/** Exams: generator + library (start, continue, report, retake, rename, archive). */
export function ExamsPage() {
  const router = useRouter();
  const [exams, setExams] = useState<(ExamRow & { attempts: AttemptInfo[] })[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const load = useCallback(async () => {
    const list = await listExams();
    setExams(await Promise.all(list.map(async (e) => ({ ...e, attempts: await examAttempts(e.id) }))));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    void load();
  }, [load]);

  const shown = (exams ?? []).filter((e) => e.archived === showArchived);
  const start = async (e: ExamRow) => router.push(`/exams/run?id=${await startExamAttempt(e)}`);

  return (
    <>
      <PageHeader title="Exams" subtitle="Timed tests in the 2026 format — adaptive like the real exam, or at a level you choose" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,420px)_1fr]">
        <ExamGenerator onCreated={load} />
        <section className="min-w-0">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Your exams</h2>
            <button className="text-xs text-muted hover:text-fg" onClick={() => setShowArchived((a) => !a)}>
              {showArchived ? "Show active" : "Show archived"}
            </button>
          </div>
          {!exams ? (
            <div className="h-32 animate-pulse rounded-2xl bg-surface-2" />
          ) : shown.length === 0 ? (
            <Card>
              <p className="text-sm text-muted">{showArchived ? "No archived exams." : "No exams yet — create one with the form."}</p>
            </Card>
          ) : (
            <ul className="space-y-3">
              {shown.map((e) => {
                const running = e.attempts.find((a) => a.status === "in_progress");
                const done = e.attempts.filter((a) => a.status === "completed");
                const last = done[0];
                const tasks = e.structure.slots.reduce((n, s) => n + (s.route === "harder" ? 0 : s.items.length), 0);
                return (
                  <li key={e.id}>
                    <Card>
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{e.title}</p>
                          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                            <Pill>{e.difficulty === "adaptive" ? "Adaptive" : `Manual ${e.difficulty}`}</Pill>
                            <Pill tone="muted">{e.timed ? "timed" : "untimed"}</Pill>
                            {!!e.options?.seen_items && <Pill tone="muted">{e.options.seen_items} seen tasks</Pill>}
                            <span>
                              {tasks} tasks · {done.length} attempt{done.length === 1 ? "" : "s"}
                            </span>
                          </p>
                        </div>
                        {last?.est_band != null && (
                          <span className="shrink-0 text-right">
                            <span className="tabular block text-2xl font-semibold">{Number(last.est_band).toFixed(1)}</span>
                            <span className="text-[11px] text-muted">last band</span>
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {running ? (
                          <Link href={`/exams/run?id=${running.id}`} className={`${buttonClass.primary} px-3 py-1.5 text-xs`}>
                            Continue
                          </Link>
                        ) : (
                          <button className={`${buttonClass.primary} px-3 py-1.5 text-xs`} onClick={() => start(e)}>
                            {done.length ? "Retake" : "Start"}
                          </button>
                        )}
                        {last && (
                          <Link href={`/exams/report?id=${last.id}`} className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`}>
                            Report
                          </Link>
                        )}
                        <button
                          className={`${buttonClass.ghost} px-2.5 py-1.5 text-xs`}
                          onClick={async () => {
                            const t = window.prompt("Exam name", e.title);
                            if (t?.trim()) {
                              await updateExam(e.id, { title: t.trim().slice(0, 120) });
                              void load();
                            }
                          }}
                        >
                          Rename
                        </button>
                        <button
                          className={`${buttonClass.ghost} ml-auto px-2.5 py-1.5 text-xs`}
                          onClick={async () => {
                            await updateExam(e.id, { archived: !e.archived });
                            void load();
                          }}
                        >
                          {e.archived ? "Unarchive" : "Archive"}
                        </button>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
