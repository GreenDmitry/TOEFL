"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { InterviewContent } from "@/lib/bank/tasks/speaking";
import { loadClips } from "@/lib/audio/client";
import { assess, logSpeechUsage } from "@/lib/speech/client";
import { timing, type Assessment } from "@/lib/speech/metrics";
import type { InterviewScore } from "@/lib/speaking/score";
import { buttonClass, Card } from "../ui";
import { NextButton } from "../practice/next-button";
import type { PlayerProps } from "../practice/types";
import { SpeakingAudio } from "./audio-io";
import { uploadRecording } from "./upload";
import { InterviewFeedback } from "./interview-feedback";
import { LevelMeter, useCountdown } from "./ui";

type Phase = "intro" | "loading" | "listen" | "speak" | "scoring" | "done" | "error";

export interface InterviewAnswer {
  transcript: string;
  scores: Assessment["scores"] | null;
  wpm: number;
  longPauses: number;
  durationSec: number;
  recording: string | null;
  words: Assessment["words"];
}

/**
 * Take an Interview: each question plays once; the learner answers for up to
 * 45 s (no preparation). Azure measures delivery (unscripted), the scoring
 * model rates content and language from the transcript.
 */
export function InterviewPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const c = InterviewContent.parse(item.content);
  const [phase, setPhase] = useState<Phase>("intro");
  const [q, setQ] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState<InterviewScore | null>(null);
  const [answers, setAnswers] = useState<InterviewAnswer[]>([]);
  const [blobUrls, setBlobUrls] = useState<string[]>([]);
  const audio = useRef<SpeakingAudio | null>(null);
  const stopRec = useRef<(() => void) | null>(null);
  const left = useCountdown(c.answer_sec, phase === "speak", q);

  useEffect(() => () => audio.current?.close(), []);
  const readLevel = useCallback(() => audio.current?.level() ?? 0, []);

  const run = async () => {
    setPhase("loading");
    setError(null);
    try {
      const a = new SpeakingAudio();
      audio.current = a;
      await a.openMic();
      const paths = (c.audio ?? []).map((x) => x.path);
      if (paths.length !== c.questions.length) throw new Error("This item has no recordings yet.");
      const buffers = await Promise.all((await loadClips(paths)).map((b) => a.decode(b)));
      const jobs: Promise<InterviewAnswer>[] = [];
      const urls: string[] = [];
      let seconds = 0;
      for (let n = 0; n < c.questions.length; n++) {
        setQ(n);
        setPhase("listen");
        await a.play(buffers[n]);
        await a.beep();
        setPhase("speak");
        const rec = a.record(c.answer_sec);
        stopRec.current = rec.stop;
        const r = await rec.done;
        stopRec.current = null;
        seconds += r.durationSec;
        urls.push(URL.createObjectURL(r.blob));
        const job = Promise.all([assess(r.blob, null), uploadRecording(item.id, n, r)]).then(([as, path]) => {
          const t = as ? timing(as) : { wpm: 0, longPauses: 0 };
          return {
            transcript: as?.text ?? "",
            scores: as && as.words.length ? as.scores : null,
            wpm: t.wpm,
            longPauses: t.longPauses,
            durationSec: Math.round(r.durationSec * 10) / 10,
            recording: path,
            words: as?.words ?? [],
          };
        });
        job.catch(() => {}); // a failure is reported when all results are awaited
        jobs.push(job);
      }
      a.close();
      audio.current = null;
      setBlobUrls(urls);
      setPhase("scoring");
      const res = await Promise.all(jobs);
      void logSpeechUsage(seconds, "speaking.interview");
      setAnswers(res);
      const payload = res.map(({ transcript, scores, wpm, longPauses, durationSec }) => ({ transcript, scores, wpm, longPauses, durationSec }));
      if (exam) {
        // exam: no waiting for the rating; the runner scores it in the background
        await onSubmit({
          userAnswer: { recordings: res.map((r) => r.recording), transcripts: res.map((r) => r.transcript) },
          score: { correct: 0, total: 0, marks: [], errors: [] },
          scores: { pending: true, answers: payload },
          feedback: { delivery: res.map(({ scores, wpm, longPauses, durationSec, recording }) => ({ scores, wpm, longPauses, durationSec, recording })) },
        });
        return;
      }
      const resp = await fetch("/api/speaking/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemId: item.id,
          answers: res.map(({ transcript, scores, wpm, longPauses, durationSec }) => ({
            transcript,
            scores,
            wpm,
            longPauses,
            durationSec,
          })),
        }),
      });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok)
        throw new Error(
          resp.status === 429
            ? "Today's budget is used up — raise it in Settings → Limits & AI."
            : (body.message ?? `Scoring failed (${body.error ?? resp.status}).`),
        );
      const s = body as InterviewScore;
      setScore(s);
      setPhase("done");
      await onSubmit({
        userAnswer: {
          recordings: res.map((r) => r.recording),
          transcripts: res.map((r) => r.transcript),
        },
        score: {
          correct: 0,
          total: 0,
          marks: [],
          errors: s.answers.flatMap((x, n) =>
            x.errors.map((e) => ({
              category: `speaking_${e.category}`,
              detail: {
                question: n + 1,
                quote: e.quote,
                correction: e.correction,
              },
            })),
          ),
        },
        scores: {
          band: s.band,
          components: s.components,
          content_bands: s.answers.map((x) => x.content_band),
        },
        feedback: {
          ...s,
          delivery: res.map(({ scores, wpm, longPauses, durationSec, recording }) => ({
            scores,
            wpm,
            longPauses,
            durationSec,
            recording,
          })),
        },
      });
    } catch (e) {
      audio.current?.close();
      audio.current = null;
      const msg = (e as Error).message ?? String(e);
      setError(/denied|NotAllowed/i.test(msg) ? "Microphone access was blocked. Allow it in the browser settings and try again." : msg);
      setPhase("error");
    }
  };

  if (phase === "intro" || phase === "error")
    return (
      <Card className="max-w-2xl">
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Take an Interview</p>
        <h2 className="mb-2 text-lg font-semibold">{c.title}</h2>
        <p className="mb-4 text-sm">You&apos;ll talk to {c.interviewer_role}.</p>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>4 questions, each played once. There is no preparation time.</li>
          <li>After the tone, answer for up to {c.answer_sec} seconds. Tap “Finish answer” if you&apos;re done earlier.</li>
          <li>Answer directly, give a reason and an example, and keep talking.</li>
        </ul>
        {error && <p className="mb-4 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        <button className={buttonClass.primary} onClick={run}>
          {phase === "error" ? "Try again" : "Start"} <span className="text-xs opacity-70">(allows the microphone)</span>
        </button>
      </Card>
    );

  if (phase !== "done")
    return (
      <Card className="max-w-2xl text-center">
        <p className="mb-6 text-xs font-medium uppercase tracking-wide text-muted">
          Question {q + 1} of {c.questions.length}
        </p>
        {phase === "loading" && <p className="text-sm text-muted">Preparing audio and microphone…</p>}
        {phase === "listen" && (
          <p className="flex items-center justify-center gap-2 text-lg font-medium">
            <span className="size-3 animate-pulse rounded-full bg-accent" /> The interviewer is speaking…
          </p>
        )}
        {phase === "speak" && (
          <div className="flex flex-col items-center gap-4">
            <p className="flex items-center gap-2 text-lg font-medium text-bad">
              <span className="size-3 animate-pulse rounded-full bg-bad" /> Answer now
            </p>
            <LevelMeter read={readLevel} active />
            <div className="h-1.5 w-56 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-bad transition-[width] duration-200" style={{ width: `${(left / c.answer_sec) * 100}%` }} />
            </div>
            <p className="tabular text-sm text-muted">{Math.ceil(left)} s</p>
            <button className={buttonClass.secondary} onClick={() => stopRec.current?.()}>
              Finish answer
            </button>
          </div>
        )}
        {phase === "scoring" && <p className="text-sm text-muted">Scoring your answers… (about 20–40 seconds)</p>}
      </Card>
    );

  return (
    <div className="max-w-3xl space-y-4">
      <InterviewFeedback
        content={c}
        score={score!}
        delivery={answers.map((a) => ({
          scores: a.scores,
          wpm: a.wpm,
          longPauses: a.longPauses,
          durationSec: a.durationSec,
          recording: a.recording,
        }))}
        localUrls={blobUrls}
      />
      <NextButton onNext={onNext} isLast={isLast} />
    </div>
  );
}
