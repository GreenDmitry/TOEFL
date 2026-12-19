"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SECTION_SPECS, type Section, type TaskType } from "@config/exam";
import { getExam, loadExamAttempt, loadExamItems, saveExamProgress, type ExamProgress, type ExamRow } from "@/lib/exam/client";
import { isRouted, moduleItems, modulesOf, routeAfterModule1, sectionsOf } from "@/lib/exam/flow";
import { questionsOf } from "@/lib/exam/session";
import { isMissingAttempt, saveResponse, type BankItem } from "@/lib/practice/client";
import { recordOutcome } from "@/lib/adaptive/skill-client";
import { PLAYERS } from "../practice/session";
import type { PlayerResult } from "../practice/types";
import { Card, buttonClass } from "../ui";

const msSince = (t: number) => performance.now() - t;
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;

/**
 * Exam runner: sections in order, module 1 → (routed) module 2, section clocks,
 * no feedback, progress saved after every answer (leave and resume any time).
 */
export function ExamRunner() {
  const router = useRouter();
  const attemptId = useSearchParams().get("id");
  const [exam, setExam] = useState<ExamRow | null>(null);
  const [items, setItems] = useState<Map<string, BankItem>>(new Map());
  const [p, setP] = useState<ExamProgress | null>(null);
  const [now, setNow] = useState(() => 0);
  const [error, setError] = useState<string | null>(null);
  const itemStart = useRef(0);
  const P = useRef<ExamProgress | null>(null);

  useEffect(() => {
    if (!attemptId) return;
    void (async () => {
      const a = await loadExamAttempt(attemptId);
      if (!a) return setError("Exam attempt not found.");
      if (a.status === "completed") return router.replace(`/exams/report?id=${attemptId}`);
      const e = await getExam(a.exam_id);
      if (!e) return setError("This exam was deleted.");
      const its = await loadExamItems(e.structure.slots.flatMap((s) => s.items));
      setItems(new Map(its.map((i) => [i.id, i as BankItem])));
      setExam(e);
      P.current = a.progress;
      setP(a.progress);
    })();
  }, [attemptId, router]);

  // the clock ticks for timed exams
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the time is read in the browser
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const update = useCallback(
    async (next: ExamProgress) => {
      P.current = next;
      setP(next);
      if (attemptId) await saveExamProgress(attemptId, next);
    },
    [attemptId],
  );

  const sections = exam ? sectionsOf(exam.structure) : [];
  const section: Section | undefined = p ? sections[p.sectionIdx] : undefined;
  const list = exam && p && section ? moduleItems(exam.structure, section, p.module, p.routes[section]) : [];
  const itemId = p ? list[p.pos] : undefined;
  const item = itemId ? items.get(itemId) : undefined;
  const started = p && section ? p.started[section] : undefined;
  const scale = (s?: Section) => (s ? (exam?.options?.time_scale?.[s] ?? 1) : 1);
  const limit = section ? Math.round(SECTION_SPECS[section].timeLimitSec * scale(section)) : 0;
  const left = exam?.timed && started && now ? limit - (now - new Date(started).getTime()) / 1000 : Infinity;

  /** Moves on after the last task of a module: route module 2, next section, or finish. */
  const advance = useCallback(
    async (cur: ExamProgress) => {
      if (!exam) return;
      const sec = sectionsOf(exam.structure)[cur.sectionIdx];
      const mods = modulesOf(exam.structure, sec);
      if (cur.module === 1 && mods.includes(2)) {
        const routes = isRouted(exam.structure, sec) ? { ...cur.routes, [sec]: routeAfterModule1(cur.answers, sec) } : cur.routes;
        return update({ ...cur, module: 2, pos: 0, routes });
      }
      const nextIdx = cur.sectionIdx + 1;
      if (nextIdx >= sectionsOf(exam.structure).length) {
        await update({ ...cur, done: true });
        return router.push(`/exams/report?id=${attemptId}`);
      }
      return update({ ...cur, sectionIdx: nextIdx, module: 1, pos: 0 });
    },
    [exam, update, router, attemptId],
  );

  // time's up: the rest of the section counts as unanswered
  const timeUp = exam?.timed && started && left <= 0;
  useEffect(() => {
    if (!timeUp || !P.current || !exam) return;
    const cur = P.current;
    void update({ ...cur, sectionIdx: cur.sectionIdx + 1, module: 1, pos: 0 }).then(() => {
      if (cur.sectionIdx + 1 >= sectionsOf(exam.structure).length) {
        void update({ ...P.current!, done: true }).then(() => router.push(`/exams/report?id=${attemptId}`));
      }
    });
  }, [timeUp, exam, update, router, attemptId]);

  const onSubmit = async (r: PlayerResult) => {
    const cur = P.current;
    if (!cur || !item || !section || !attemptId) return;
    const scores = r.scores ?? { correct: r.score.correct, total: r.score.total, marks: r.score.marks };
    try {
      await saveResponse({
        attemptId,
        item,
        userAnswer: r.userAnswer,
        isCorrect: r.score.total ? r.score.correct === r.score.total : null,
        timeMs: msSince(itemStart.current),
        scores,
        feedback: r.feedback,
        errors: r.score.errors,
      });
      if (!(scores as { pending?: boolean }).pending) void recordOutcome(item, scores).catch(() => {});
    } catch (e) {
      setError(
        isMissingAttempt(e)
          ? "This exam attempt was deleted (for example in History), so answers can't be saved. Start the exam again from Exams."
          : `Your answer couldn't be saved (${(e as Error).message}). Check your connection and submit again.`,
      );
      return;
    }
    const answer = {
      itemId: item.id,
      taskType: item.task_type as TaskType,
      section,
      module: cur.module,
      difficulty: Number(item.difficulty) || 0,
      correct: r.score.correct,
      total: r.score.total || questionsOf(item),
      band: typeof (scores as { band?: number }).band === "number" ? (scores as { band: number }).band : undefined,
    };
    const next = { ...cur, pos: cur.pos + 1, answers: [...cur.answers, answer] };
    if (next.pos >= list.length) await advance(next);
    else await update(next);
  };

  useEffect(() => {
    itemStart.current = performance.now();
  }, [itemId]);

  if (error) return <p className="rounded-xl bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>;
  if (!exam || !p) return <div className="h-48 animate-pulse rounded-2xl bg-surface-2" />;
  if (!section) return <div className="h-48 animate-pulse rounded-2xl bg-surface-2" />;

  // section intro: its clock starts when the learner is ready
  if (!started) {
    const spec = SECTION_SPECS[section];
    return (
      <Card className="max-w-xl">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">
          Section {p.sectionIdx + 1} of {sections.length}
        </p>
        <h2 className="mb-2 text-2xl font-semibold tracking-tight">{spec.label}</h2>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>
            {moduleItems(exam.structure, section, 1).length} tasks in module 1
            {modulesOf(exam.structure, section).includes(2) ? (isRouted(exam.structure, section) ? ", then an adaptive module 2" : ", then module 2") : ""}.
          </li>
          {exam.timed ? <li>{Math.round((spec.timeLimitSec / 60) * scale(section))} minutes. The clock keeps running if you leave.</li> : <li>Untimed.</li>}
          <li>No feedback until the end{section === "listening" ? "; audio plays once" : ""}.</li>
        </ul>
        <div className="flex gap-3">
          <button className={buttonClass.primary} onClick={() => update({ ...p, started: { ...p.started, [section]: new Date().toISOString() } })}>
            Start {spec.label}
          </button>
          <button className={buttonClass.ghost} onClick={() => router.push("/exams")}>
            Save &amp; exit
          </button>
        </div>
      </Card>
    );
  }

  const Player = item ? PLAYERS[item.task_type as TaskType] : null;
  return (
    <div>
      <div className="sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-10 -mx-4 mb-4 flex items-center gap-3 border-b border-border bg-bg/95 px-4 py-2 text-sm backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
        <span className="font-semibold">{SECTION_SPECS[section].label}</span>
        <span className="text-xs text-muted">
          Module {p.module} · {Math.min(p.pos + 1, list.length)}/{list.length}
        </span>
        {exam.timed && (
          <span className={`tabular ml-auto rounded-lg px-2 py-0.5 font-semibold ${left < 120 ? "bg-bad/15 text-bad" : "bg-surface-2"}`} aria-label="Time left">
            {clock(left)}
          </span>
        )}
        <button className={`${exam.timed ? "" : "ml-auto"} text-xs text-muted hover:text-fg`} onClick={() => router.push("/exams")}>
          Save &amp; exit
        </button>
      </div>
      {item && Player ? (
        <Player key={item.id} item={item} onSubmit={onSubmit} onNext={() => {}} isLast={false} exam />
      ) : (
        <Card>
          <p className="text-sm text-muted">This task is no longer in the bank — skipping it.</p>
          <button className={`${buttonClass.secondary} mt-3`} onClick={() => (p.pos + 1 >= list.length ? advance({ ...p, pos: p.pos + 1 }) : update({ ...p, pos: p.pos + 1 }))}>
            Continue
          </button>
        </Card>
      )}
    </div>
  );
}
