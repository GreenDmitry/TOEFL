"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SECTION_SPECS, type Section } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { finishExamAttempt, getExam, loadExamAttempt, loadExamItems, startExamAttempt, type ExamRow } from "@/lib/exam/client";
import { buildReport, type SectionResult } from "@/lib/exam/flow";
import { collectAnswers, ratePending, taskLabel } from "@/lib/exam/session";
import type { ExamReport as Report } from "@/lib/exam/score";
import { Card, SECTION_STYLE, buttonClass } from "../ui";
import { Icon } from "../icons";

interface Data {
  exam: ExamRow;
  sections: Partial<Record<Section, SectionResult>>;
  report: Report;
  byTask: { task: string; correct: number; total: number; bands: number[] }[];
  difficulty: string;
}

/** Exam report: estimated section bands, the module-2 route, results per task, links to review and retake. */
export function ExamReportView() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState("Loading…");

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const a = await loadExamAttempt(id);
      if (!a) return setStatus("Exam attempt not found.");
      const exam = await getExam(a.exam_id);
      if (!exam) return setStatus("This exam was deleted.");
      const sb = supabaseBrowser();
      const fetchResponses = async () =>
        (
          await sb
            .from("responses")
            .select("id, item_id, user_answer, scores, feedback, item:items(id, task_type, difficulty, content)")
            .eq("attempt_id", id)
        ).data ?? [];
      let rs = await fetchResponses();
      if (rs.some((r) => (r.scores as { pending?: boolean } | null)?.pending)) {
        setStatus("Rating your writing and speaking… (about 30–60 seconds)");
        await ratePending(rs as never);
        rs = await fetchResponses();
      }
      const items = await loadExamItems(exam.structure.slots.flatMap((s) => s.items));
      const map = new Map(items.map((i) => [i.id, i]));
      const answers = collectAnswers(exam.structure, a.progress.routes, map, rs as never);
      const { sections, report } = buildReport(exam.structure, exam.difficulty, answers, a.progress.routes);
      const byTaskMap = new Map<string, { task: string; correct: number; total: number; bands: number[] }>();
      for (const x of answers) {
        const t = byTaskMap.get(x.taskType) ?? { task: taskLabel(x.taskType), correct: 0, total: 0, bands: [] };
        t.correct += x.correct;
        t.total += x.total;
        if (typeof x.band === "number") t.bands.push(x.band);
        byTaskMap.set(x.taskType, t);
      }
      if (a.status !== "completed") {
        const bands = Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v!.band]));
        await finishExamAttempt(id, bands, report.overall ?? report.partialMean, { ...a.meta, routes: a.progress.routes, band: report.overall ?? report.partialMean });
      }
      setData({ exam, sections, report, byTask: [...byTaskMap.values()], difficulty: exam.difficulty });
    })().catch((e) => setStatus(`Could not build the report: ${(e as Error).message}`));
  }, [id]);

  if (!data) return <Card><p className="text-sm text-muted">{status}</p></Card>;
  const { report, sections } = data;
  const headline = report.overall ?? report.partialMean;
  return (
    <div className="space-y-4">
      <Card>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{data.exam.title}</p>
        <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <p className="text-xs text-muted">{report.overall !== null ? "Estimated overall band" : "Estimated band (sections taken)"}</p>
            <p className="tabular text-5xl font-semibold tracking-tight">{headline?.toFixed(1) ?? "—"}</p>
          </div>
          <p className="max-w-md text-xs text-muted">
            {report.overall !== null
              ? "Average of the four section bands, rounded to the nearest 0.5."
              : `Based on ${Object.keys(sections).length} section${Object.keys(sections).length === 1 ? "" : "s"}; the official overall needs all four.`}{" "}
            Estimates from our band tables, not official ETS scores.
          </p>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.entries(sections) as [Section, SectionResult][]).map(([sec, r]) => {
          const st = SECTION_STYLE[sec];
          return (
            <Card key={sec}>
              <div className="flex items-center gap-3">
                <span className={`grid size-10 place-items-center rounded-xl ${st.soft} ${st.text}`}>
                  <Icon name={st.icon} className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{SECTION_SPECS[sec].label}</p>
                  <p className="truncate text-xs text-muted">{r.detail}</p>
                </div>
                <p className="tabular text-3xl font-semibold">{r.band.toFixed(1)}</p>
              </div>
              {r.route && r.route !== "unrouted" && (
                <p className="mt-2 text-xs text-muted">
                  {data.difficulty === "adaptive"
                    ? `Module 2: ${r.route === "harder" ? "harder (C2) — the top bands were reachable" : "easier (B2) — capped at 4.5"}`
                    : `Manual ${data.difficulty}: band table for ${r.route === "harder" ? "hard" : "easy"} tasks`}
                </p>
              )}
            </Card>
          );
        })}
      </div>

      <Card>
        <p className="mb-2 text-sm font-semibold">Results by task</p>
        <ul className="divide-y divide-border text-sm">
          {data.byTask.map((t) => (
            <li key={t.task} className="flex items-center justify-between py-2">
              <span>{t.task}</span>
              <span className="tabular text-muted">
                {t.bands.length ? `band ${(t.bands.reduce((a, b) => a + b, 0) / t.bands.length).toFixed(1)}` : `${t.correct}/${t.total} · ${t.total ? Math.round((t.correct / t.total) * 100) : 0} %`}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Link href={`/history/view?id=${id}`} className={buttonClass.primary}>
          Review answers
        </Link>
        <button
          className={buttonClass.secondary}
          onClick={async () => {
            const attemptId = await startExamAttempt(data.exam);
            router.push(`/exams/run?id=${attemptId}`);
          }}
        >
          Retake this exam
        </button>
        <Link href="/exams" className={buttonClass.ghost}>
          All exams
        </Link>
      </div>
    </div>
  );
}
