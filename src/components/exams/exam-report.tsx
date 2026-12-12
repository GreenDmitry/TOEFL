"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SECTION_SPECS, type Section } from "@config/exam";
import { supabaseBrowser } from "@/lib/supabase/client";
import { examAttempts, finishExamAttempt, getExam, loadExamAttempt, loadExamItems, startExamAttempt, type ExamRow } from "@/lib/exam/client";
import { SECTION_ORDER } from "@config/exam";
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
  attempts: { id: string; date: string; overall: number | null; bands: Partial<Record<Section, number>> }[];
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
      const all = (await examAttempts(exam.id))
        .filter((x) => x.status === "completed" || x.id === id)
        .map((x) => ({
          id: x.id,
          date: x.finished_at ?? x.started_at,
          overall: x.id === id ? (report.overall ?? report.partialMean) : x.est_band == null ? null : Number(x.est_band),
          bands: x.id === id ? (Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v!.band])) as Partial<Record<Section, number>>) : ((x.section_bands ?? {}) as Partial<Record<Section, number>>),
        }))
        .sort((a, b) => a.date.localeCompare(b.date));
      setData({ exam, sections, report, byTask: [...byTaskMap.values()], difficulty: exam.difficulty, attempts: all });
    })().catch((e) => setStatus(`Could not build the report: ${(e as Error).message}`));
  }, [id]);

  if (!data) return <Card><p className="text-sm text-muted">{status}</p></Card>;
  const { report, sections } = data;
  const headline = report.overall ?? report.partialMean;
  return (
    <div className="space-y-4">
      <Card>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{data.exam.options?.code ? `${data.exam.options.code} · ` : ""}{data.exam.title}</p>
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

      {data.attempts.length > 1 && <CompareAttempts rows={data.attempts} current={id!} />}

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

/** Every attempt of this exam side by side, with the change from the previous one. */
function CompareAttempts({ rows, current }: { rows: Data["attempts"]; current: string }) {
  const cols = SECTION_ORDER.filter((s) => rows.some((r) => typeof r.bands[s] === "number"));
  const delta = (a: number | null | undefined, b: number | null | undefined) => {
    if (a == null || b == null) return null;
    const d = Math.round((a - b) * 10) / 10;
    return d === 0 ? null : d;
  };
  return (
    <Card>
      <p className="mb-2 text-sm font-semibold">Your attempts at this exam</p>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[22rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">Date</th>
              {cols.map((c) => (
                <th key={c} className="px-2 py-1.5 text-right font-medium">
                  {SECTION_SPECS[c].label}
                </th>
              ))}
              <th className="py-1.5 pl-2 text-right font-medium">Overall</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => {
              const prev = rows[i - 1];
              const d = prev ? delta(r.overall, prev.overall) : null;
              return (
                <tr key={r.id} className={r.id === current ? "font-semibold" : ""}>
                  <td className="py-2 pr-3 text-muted">
                    {new Date(r.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                    {r.id === current ? " · this one" : ""}
                  </td>
                  {cols.map((c) => (
                    <td key={c} className="tabular px-2 py-2 text-right">
                      {r.bands[c]?.toFixed(1) ?? "—"}
                    </td>
                  ))}
                  <td className="tabular py-2 pl-2 text-right">
                    {r.overall?.toFixed(1) ?? "—"}
                    {d !== null && <span className={`ml-1 text-xs ${d > 0 ? "text-good" : "text-bad"}`}>{d > 0 ? `+${d}` : d}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
