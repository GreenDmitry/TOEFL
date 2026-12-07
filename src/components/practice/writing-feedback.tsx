"use client";
import { useState } from "react";
import { diffWords } from "@/lib/writing/diff";

export interface WritingScoreView {
  band: number;
  runs: number[];
  subscores: Record<string, number>;
  summary: string;
  strengths: string[];
  improvements: string[];
  errors: { quote: string; category: string; correction: string; explanation: string }[];
  corrected: string;
  model_answer: string;
  word_count: number;
}

const SUB_LABELS: Record<string, string> = {
  task_fulfilment: "Task fulfilment",
  development: "Development",
  organization: "Organisation",
  grammar: "Grammar",
  vocabulary: "Vocabulary",
  register: "Register & tone",
};

/** Writing results: band, sub-scores, error list, diff with the corrected version, band-6 model answer. */
export function WritingFeedback({ score, original }: { score: WritingScoreView; original: string }) {
  const [tab, setTab] = useState<"diff" | "model">("diff");
  const diff = diffWords(original, score.corrected);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <p className="text-xs text-muted">Estimated band</p>
          <p className="tabular text-4xl font-semibold">{score.band.toFixed(1)}</p>
        </div>
        <p className="text-xs text-muted">
          {score.runs.length} independent ratings: {score.runs.map((r) => r.toFixed(1)).join(" · ")} · {score.word_count} words
        </p>
      </div>
      <p className="text-sm">{score.summary}</p>

      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(score.subscores).map(([k, v]) => (
          <div key={k} className="flex items-center gap-3 text-sm">
            <span className="w-36 shrink-0 text-muted">{SUB_LABELS[k] ?? k}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-accent" style={{ width: `${(v / 6) * 100}%` }} />
            </div>
            <span className="tabular w-8 text-right">{v.toFixed(1)}</span>
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-sm font-medium">Strengths</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">{score.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium">To improve</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">{score.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      </div>

      {score.errors.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">Language errors ({score.errors.length})</p>
          <ul className="space-y-2 text-sm">
            {score.errors.map((e, i) => (
              <li key={i} className="rounded-lg border border-border bg-surface-2 p-3">
                <span className="text-bad line-through decoration-1">{e.quote}</span>
                <span className="mx-1.5 text-muted">→</span>
                <span className="font-medium text-good">{e.correction}</span>
                <span className="ml-2 rounded-full border border-border px-1.5 text-[11px] text-muted">{e.category.replace(/_/g, " ")}</span>
                <span className="mt-1 block text-muted">{e.explanation}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div role="tablist" className="mb-2 inline-flex rounded-lg border border-border bg-surface-2 p-0.5 text-sm">
          {(["diff", "model"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 ${tab === t ? "bg-surface font-medium shadow-sm" : "text-muted"}`}
            >
              {t === "diff" ? "Your text, corrected" : "Band-6 model answer"}
            </button>
          ))}
        </div>
        <div className="whitespace-pre-wrap rounded-xl border border-border bg-surface p-4 text-[15px] leading-relaxed">
          {tab === "diff"
            ? diff.map((p, i) =>
                p.type === "same" ? (
                  <span key={i}>{p.text}</span>
                ) : p.type === "del" ? (
                  <del key={i} className="bg-bad/15 text-bad decoration-1">
                    {p.text}
                  </del>
                ) : (
                  <ins key={i} className="bg-good/15 text-good no-underline">
                    {p.text}
                  </ins>
                ),
              )
            : score.model_answer}
        </div>
      </div>
    </div>
  );
}
