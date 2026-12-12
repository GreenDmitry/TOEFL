"use client";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ListeningContent } from "@/lib/bank/tasks/listening";
import { McqExplanation, McqKey } from "@/lib/bank/tasks/mcq";
import { scoreListening, type ObjectiveScore } from "@/lib/practice/score";
import { getReplay, REPLAY_KEY } from "@/lib/audio/client";
import { buttonClass } from "../ui";
import type { PlayerProps } from "./types";
import { NextButton } from "./next-button";
import { ListeningAudio } from "./listening-audio";

const QTYPE: Record<string, string> = {
  pragmatics: "Best response",
  main_idea: "Main idea",
  detail: "Detail",
  inference: "Inference",
  speaker_purpose: "Speaker's purpose",
  attitude: "Attitude",
};

const subscribeReplay = (cb: () => void) => {
  window.addEventListener("listening-replay", cb);
  window.addEventListener("storage", (e) => e.key === REPLAY_KEY && cb());
  return () => window.removeEventListener("listening-replay", cb);
};
export const useReplay = () => useSyncExternalStore(subscribeReplay, getReplay, () => false);

/**
 * Listening (all four task types): play the audio (once by default), then the
 * questions appear, as on the real test. Feedback shows the transcript.
 */
export function ListeningPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const c = useMemo(() => ListeningContent.parse(item.content), [item.content]);
  const key = useMemo(() => McqKey.parse(item.answer_key), [item.answer_key]);
  const expl = useMemo(() => McqExplanation.safeParse(item.explanation), [item.explanation]);
  const replayPref = useReplay();
  const replay = exam ? false : replayPref; // exams: audio plays once
  const [heard, setHeard] = useState(false);
  const [speaking, setSpeaking] = useState(-1);
  const [answers, setAnswers] = useState<(number | null)[]>(() => c.questions.map(() => null));
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<ObjectiveScore | null>(null);
  const onEnded = useCallback(() => setHeard(true), []);
  const onClip = useCallback((i: number) => setSpeaking(i), []);
  const speakerOf = (clipIndex: number) => c.segments[clipIndex]?.speaker ?? -1;

  const submit = async () => {
    if (result) return;
    const s = scoreListening(c, key, answers);
    setResult(s);
    await onSubmit({ userAnswer: { answers }, score: s });
  };

  useEffect(() => {
    if (!heard || result) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[1-4]$/.test(e.key)) {
        const opt = Number(e.key) - 1;
        setAnswers((a) => a.map((x, i) => (i === current ? opt : x)));
        setCurrent((q) => Math.min(c.questions.length - 1, q + 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (current < c.questions.length - 1) setCurrent((q) => q + 1);
        else submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!c.audio?.length) return <p className="text-sm text-bad">This item has no audio yet.</p>;

  return (
    <div className="max-w-3xl space-y-5">
      {c.kind !== "choose_response" && <p className="text-sm text-muted">{c.context}</p>}

      {c.kind === "conversation" && (
        <div className="flex gap-3">
          {c.speakers.map((s, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                speakerOf(speaking) === i ? "border-sec-listening bg-sec-listening/10 font-medium" : "border-border"
              }`}
            >
              <span className={`size-2 rounded-full ${speakerOf(speaking) === i ? "animate-pulse bg-sec-listening" : "bg-border"}`} />
              {s.role}
              {s.name ? ` · ${s.name}` : ""}
            </div>
          ))}
        </div>
      )}

      <ListeningAudio clips={c.audio} replay={replay} onEnded={onEnded} onClip={onClip} />

      {!heard ? (
        <p className="text-sm text-muted">
          {c.kind === "choose_response" ? "The answer choices appear after the audio." : "The questions appear after the audio ends."}
        </p>
      ) : (
        <div className="space-y-4">
          {c.questions.map((q, qi) => {
            const mine = answers[qi];
            return (
              <fieldset
                key={q.id}
                className={`rounded-2xl border bg-surface p-4 ${!result && qi === current ? "border-accent" : "border-border"}`}
              >
                <legend className="sr-only">Question {qi + 1}</legend>
                <p className="mb-1 text-xs text-muted" data-no-lookup onClick={() => setCurrent(qi)}>
                  {c.questions.length > 1 ? `Question ${qi + 1} · ` : ""}
                  {QTYPE[q.type] ?? q.type}
                </p>
                <p className="mb-3 font-medium">{q.stem}</p>
                <div className="grid gap-2">
                  {q.options.map((o, oi) => {
                    const isKey = result && key.answers[qi] === oi;
                    const wrongPick = result && mine === oi && !isKey;
                    return (
                      <label
                        key={oi}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-[15px] ${
                          isKey ? "border-good bg-good/10" : wrongPick ? "border-bad bg-bad/10" : mine === oi ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`lq${qi}`}
                          className="sr-only"
                          disabled={!!result}
                          checked={mine === oi}
                          onChange={() => {
                            setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)));
                            setCurrent(Math.min(c.questions.length - 1, qi + 1));
                          }}
                        />
                        <span className="tabular mt-px text-xs text-muted">{oi + 1}</span>
                        <span>{o}</span>
                      </label>
                    );
                  })}
                </div>
                {result && expl.success && (
                  <div className="mt-3 space-y-1.5 text-sm">
                    <p>
                      <span className={`font-medium ${result.marks[qi] ? "text-good" : "text-bad"}`}>{result.marks[qi] ? "Correct. " : "Incorrect. "}</span>
                      {expl.data.questions[qi]?.why_correct}
                    </p>
                    {mine !== null && !result.marks[qi] && expl.data.questions[qi]?.why_wrong[mine] && (
                      <p className="text-muted">Your choice: {expl.data.questions[qi].why_wrong[mine]}</p>
                    )}
                  </div>
                )}
              </fieldset>
            );
          })}

          {!result ? (
            <div className="flex items-center gap-3">
              <button className={buttonClass.primary} onClick={submit} disabled={answers.every((a) => a === null)}>
                {exam ? "Submit & continue" : "Check answers"}
              </button>
              <span className="text-xs text-muted">keys 1–4, Enter</span>
            </div>
          ) : (
            <>
              <details className="rounded-2xl border border-border bg-surface p-4 text-sm" open={!result.marks.every(Boolean)}>
                <summary className="cursor-pointer font-medium">Transcript</summary>
                <div className="mt-3 space-y-2 leading-relaxed">
                  {c.segments.map((s, i) => (
                    <p key={i}>
                      {(c.kind === "conversation" || c.speakers.length > 1) && (
                        <span className="font-medium text-sec-listening">{c.speakers[s.speaker]?.role}: </span>
                      )}
                      {s.text}
                    </p>
                  ))}
                </div>
              </details>
              <div className="flex items-center gap-4">
                <span className="text-sm font-medium">
                  {result.correct} / {result.total} correct
                </span>
                <NextButton onNext={onNext} isLast={isLast} />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
