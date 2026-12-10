"use client";
import { InterviewContent, RepeatContent } from "@/lib/bank/tasks/speaking";
import type { ResponseRow } from "@/lib/practice/history";
import type { AssessedWord, AzureScores } from "@/lib/speech/metrics";
import { InterviewFeedback, type DeliveryView, type InterviewScoreView } from "./interview-feedback";
import { recordingUrl } from "./upload";
import { AssessedText, PlayButton, ScoreChips } from "./ui";

/** History view of a speaking response (recordings, Azure word marks, rater feedback). */
export function SpeakingReview({ r }: { r: ResponseRow }) {
  if (r.item.task_type === "listen_and_repeat") {
    const c = RepeatContent.parse(r.item.content);
    const fb =
      (
        r.feedback as {
          sentences?: {
            words: AssessedWord[];
            said: string;
            recording: string | null;
          }[];
        } | null
      )?.sentences ?? [];
    const sc =
      (r.scores as {
        band?: number;
        sentences?: { scores: AzureScores | null; composite: number }[];
      } | null) ?? {};
    return (
      <>
        <p className="mb-1 font-medium">{c.title}</p>
        <p className="mb-3 text-sm text-muted">{c.scene}</p>
        {typeof sc.band === "number" && <p className="tabular mb-3 text-2xl font-semibold">Band {sc.band.toFixed(1)}</p>}
        <ol className="space-y-3 text-sm">
          {c.sentences.map((s, i) => {
            const f = fb[i];
            const m = sc.sentences?.[i];
            return (
              <li key={s.id}>
                <p className="mb-1">
                  <AssessedText words={(f?.words ?? []).filter((w) => w.error !== "Insertion")} fallback={s.text} />
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {m?.scores && (
                    <ScoreChips
                      scores={{
                        accuracy: m.scores.accuracy,
                        complete: m.scores.completeness,
                        fluency: m.scores.fluency,
                        prosody: m.scores.prosody,
                      }}
                    />
                  )}
                  {f?.recording && <PlayButton src={() => recordingUrl(f.recording!)} label="You" />}
                </div>
              </li>
            );
          })}
        </ol>
      </>
    );
  }
  const c = InterviewContent.parse(r.item.content);
  const fb = r.feedback as (InterviewScoreView & { delivery?: DeliveryView[] }) | null;
  const transcripts = (r.user_answer as { transcripts?: string[] } | null)?.transcripts ?? [];
  if (!fb?.answers) return <p className="text-sm text-muted">No feedback stored for this answer.</p>;
  return (
    <div className="space-y-4">
      <InterviewFeedback content={c} score={fb} delivery={fb.delivery ?? []} transcripts={transcripts} />
    </div>
  );
}
