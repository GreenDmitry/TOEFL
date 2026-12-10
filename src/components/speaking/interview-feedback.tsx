"use client";
import type { InterviewContent } from "@/lib/bank/tasks/speaking";
import type { AzureScores } from "@/lib/speech/metrics";
import { Card } from "../ui";
import { recordingUrl } from "./upload";
import { PlayButton, ScoreChips } from "./ui";

export interface InterviewScoreView {
  band: number;
  components: Record<string, number>;
  overall_summary: string;
  answers: {
    content_band: number;
    summary: string;
    strengths: string[];
    improvements: string[];
    errors: {
      quote: string;
      category: string;
      correction: string;
      explanation: string;
    }[];
    better_answer: string;
  }[];
}

export interface DeliveryView {
  scores: AzureScores | null;
  wpm: number;
  longPauses: number;
  durationSec: number;
  recording: string | null;
}

const LABEL: Record<string, string> = {
  content: "Content & language",
  pronunciation: "Pronunciation",
  fluency: "Fluency",
  prosody: "Intonation & rhythm",
};

/** Interview results (practice screen and History). */
export function InterviewFeedback({
  content,
  score,
  delivery,
  transcripts,
  localUrls,
}: {
  content: InterviewContent;
  score: InterviewScoreView;
  delivery: DeliveryView[];
  transcripts?: string[];
  localUrls?: string[];
}) {
  return (
    <>
      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-6">
          <div>
            <p className="text-xs text-muted">Estimated band</p>
            <p className="tabular text-4xl font-semibold">{score.band.toFixed(1)}</p>
          </div>
          <p className="max-w-md text-sm">{score.overall_summary}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(score.components).map(([k, v]) => (
            <div key={k} className="flex items-center gap-3 text-sm">
              <span className="w-36 shrink-0 text-muted">{LABEL[k] ?? k}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full bg-accent" style={{ width: `${(v / 6) * 100}%` }} />
              </div>
              <span className="tabular w-8 text-right">{v.toFixed(1)}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-muted">
          Content & language is rated by AI from the transcript; delivery is measured by Azure pronunciation assessment.
        </p>
      </Card>
      {content.questions.map((q, i) => {
        const a = score.answers[i];
        const d = delivery[i];
        const transcript = transcripts?.[i];
        return (
          <Card key={q.id}>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Question {i + 1}</p>
            <p className="mb-3 font-medium">{q.text}</p>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="tabular rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                content {a?.content_band.toFixed(1)}
              </span>
              {d?.scores && (
                <ScoreChips
                  scores={{
                    pronunciation: d.scores.accuracy,
                    fluency: d.scores.fluency,
                    prosody: d.scores.prosody,
                  }}
                />
              )}
              {d && (
                <span className="text-[11px] text-muted">
                  {d.wpm} words/min · {d.longPauses} long pauses · {Math.round(d.durationSec)} s
                </span>
              )}
              {d && <PlayButton src={localUrls?.[i] ?? (d.recording ? () => recordingUrl(d.recording!) : null)} label="Your answer" />}
            </div>
            {transcript !== undefined && (
              <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-sm italic">“{transcript || "nothing recognised"}”</p>
            )}
            {a && (
              <div className="space-y-3 text-sm">
                <p>{a.summary}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 font-medium">Strengths</p>
                    <ul className="list-disc space-y-1 pl-5">
                      {a.strengths.map((s, k) => (
                        <li key={k}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="mb-1 font-medium">To improve</p>
                    <ul className="list-disc space-y-1 pl-5">
                      {a.improvements.map((s, k) => (
                        <li key={k}>{s}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                {a.errors.length > 0 && (
                  <ul className="space-y-1">
                    {a.errors.map((e, k) => (
                      <li key={k}>
                        <del className="text-bad">{e.quote}</del> → <ins className="text-good no-underline">{e.correction}</ins>{" "}
                        <span className="text-muted">— {e.explanation}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <details>
                  <summary className="cursor-pointer text-accent">A band-6 answer</summary>
                  <p className="mt-2 rounded-lg bg-surface-2 px-3 py-2">{a.better_answer}</p>
                </details>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}
