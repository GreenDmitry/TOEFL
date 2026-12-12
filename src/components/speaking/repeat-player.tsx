"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { RepeatContent } from "@/lib/bank/tasks/speaking";
import { loadClips } from "@/lib/audio/client";
import { assess, logSpeechUsage } from "@/lib/speech/client";
import { alignReference, repeatBand, repeatComposite, type Assessment } from "@/lib/speech/metrics";
import { buttonClass, Card } from "../ui";
import { NextButton } from "../practice/next-button";
import type { PlayerProps } from "../practice/types";
import { SpeakingAudio, type Recording } from "./audio-io";
import { uploadRecording } from "./upload";
import { AssessedText, LevelMeter, PlayButton, ScoreChips, useCountdown } from "./ui";

type Phase = "intro" | "loading" | "listen" | "speak" | "scoring" | "done" | "error";

/** Recording window: time to say the sentence at a relaxed pace + a margin. */
const windowFor = (clipSec: number, words: number) => Math.round(Math.max(clipSec * 1.6, words * 0.55) + 2.5);

export interface RepeatSentenceResult {
  text: string;
  said: string;
  scores: Assessment["scores"] | null;
  words: Assessment["words"];
  composite: number;
  recording: string | null;
}

/**
 * Listen and Repeat: each sentence plays ONCE, a tone sounds, the learner
 * repeats it; Azure scores accuracy, completeness, fluency and prosody against
 * the sentence. Recordings are saved for replay in History.
 */
export function RepeatPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const c = RepeatContent.parse(item.content);
  const [phase, setPhase] = useState<Phase>("intro");
  const [i, setI] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<RepeatSentenceResult[] | null>(null);
  const [band, setBand] = useState<number | null>(null);
  const [blobUrls, setBlobUrls] = useState<string[]>([]);
  const audio = useRef<SpeakingAudio | null>(null);
  const stopRec = useRef<(() => void) | null>(null);
  const [limit, setLimit] = useState(10);
  const left = useCountdown(limit, phase === "speak", i);

  useEffect(() => () => audio.current?.close(), []);
  void exam; // same flow in exams: Azure scores each sentence; the runner hides the result
  const readLevel = useCallback(() => audio.current?.level() ?? 0, []);

  const run = async () => {
    setPhase("loading");
    setError(null);
    try {
      const a = new SpeakingAudio();
      audio.current = a;
      await a.openMic();
      const paths = (c.audio ?? []).map((x) => x.path);
      if (paths.length !== c.sentences.length) throw new Error("This item has no recordings yet.");
      const buffers = await Promise.all((await loadClips(paths)).map((b) => a.decode(b)));
      const jobs: Promise<RepeatSentenceResult>[] = [];
      const urls: string[] = [];
      let seconds = 0;
      for (let n = 0; n < c.sentences.length; n++) {
        setI(n);
        setPhase("listen");
        await a.play(buffers[n]);
        await a.beep();
        const words = c.sentences[n].text.split(/\s+/).length;
        setLimit(windowFor(buffers[n].duration, words));
        setPhase("speak");
        const rec = a.record(windowFor(buffers[n].duration, words));
        stopRec.current = rec.stop;
        const r: Recording = await rec.done;
        stopRec.current = null;
        seconds += r.durationSec;
        urls.push(URL.createObjectURL(r.blob));
        const text = c.sentences[n].text;
        // score and save in the background while the next sentence plays
        const job = Promise.all([assess(r.blob, text), uploadRecording(item.id, n, r)]).then(([as, path]) => ({
          text,
          said: as?.text ?? "",
          scores: as && as.words.length ? as.scores : null,
          words: alignReference(text, as?.words ?? []),
          composite: as && as.words.length ? repeatComposite(as.scores) : 0,
          recording: path,
        }));
        job.catch(() => {}); // a failure is reported when all results are awaited
        jobs.push(job);
      }
      setBlobUrls(urls);
      setPhase("scoring");
      const res = await Promise.all(jobs);
      const b = repeatBand(res.map((r) => r.scores));
      void logSpeechUsage(seconds, "speaking.repeat");
      setResults(res);
      setBand(b.band);
      setPhase("done");
      a.close();
      audio.current = null;
      const marks = res.map((r) => r.composite >= 0.85);
      await onSubmit({
        userAnswer: {
          recordings: res.map((r) => r.recording),
          said: res.map((r) => r.said),
        },
        score: {
          correct: marks.filter(Boolean).length,
          total: marks.length,
          marks,
          errors: res.flatMap((r, n) =>
            r.composite < 0.7
              ? [
                  {
                    category: "speaking_repeat",
                    detail: { sentence: n + 1, expected: r.text, said: r.said },
                  },
                ]
              : [],
          ),
        },
        scores: {
          band: b.band,
          pct: b.pct,
          sentences: res.map((r) => ({
            scores: r.scores,
            composite: Math.round(r.composite * 1000) / 1000,
          })),
        },
        feedback: {
          sentences: res.map((r) => ({
            words: r.words,
            said: r.said,
            recording: r.recording,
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
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Listen and Repeat</p>
        <h2 className="mb-2 text-lg font-semibold">{c.title}</h2>
        <p className="mb-4 text-sm">{c.scene}</p>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>You&apos;ll hear 7 sentences, one at a time, each only once.</li>
          <li>After the tone, repeat the sentence exactly. Recording stops by itself, or tap “Done”.</li>
          <li>Use headphones if you can, in a quiet place.</li>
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
          Sentence {Math.min(i + 1, 7)} of {c.sentences.length}
        </p>
        {phase === "loading" && <p className="text-sm text-muted">Preparing audio and microphone…</p>}
        {phase === "listen" && (
          <p className="flex items-center justify-center gap-2 text-lg font-medium">
            <span className="size-3 animate-pulse rounded-full bg-accent" /> Listen…
          </p>
        )}
        {phase === "speak" && (
          <div className="flex flex-col items-center gap-4">
            <p className="flex items-center gap-2 text-lg font-medium text-bad">
              <span className="size-3 animate-pulse rounded-full bg-bad" /> Speak now
            </p>
            <LevelMeter read={readLevel} active />
            <p className="tabular text-sm text-muted">{Math.ceil(left)} s</p>
            <button className={buttonClass.secondary} onClick={() => stopRec.current?.()}>
              Done
            </button>
          </div>
        )}
        {phase === "scoring" && <p className="text-sm text-muted">Scoring your pronunciation…</p>}
        <div className="mx-auto mt-8 flex max-w-xs gap-1">
          {c.sentences.map((s) => (
            <span
              key={s.id}
              className={`h-1 flex-1 rounded-full ${s.id < i || phase === "scoring" ? "bg-accent" : s.id === i ? "bg-accent/50" : "bg-surface-2"}`}
            />
          ))}
        </div>
      </Card>
    );

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-6">
          <div>
            <p className="text-xs text-muted">Estimated band</p>
            <p className="tabular text-4xl font-semibold">{band?.toFixed(1)}</p>
          </div>
          <p className="text-xs text-muted">
            Accuracy, completeness, fluency and prosody per sentence (Azure pronunciation assessment).
            <br />
            <span className="text-bad line-through">omitted</span> ·{" "}
            <span className="bg-warn/20 underline decoration-warn decoration-wavy">mispronounced</span> ·{" "}
            <span className="italic">added</span>
          </p>
        </div>
        <ol className="space-y-4">
          {results!.map((r, n) => (
            <li key={n} className="border-t border-border pt-3 text-sm first:border-0 first:pt-0">
              <p className="mb-1 flex items-start gap-2">
                <span
                  className={`mt-0.5 size-2 shrink-0 rounded-full ${r.composite >= 0.85 ? "bg-good" : r.composite >= 0.7 ? "bg-warn" : "bg-bad"}`}
                />
                <AssessedText words={r.words.filter((w) => w.error !== "Insertion")} fallback={`${r.text} — nothing was recognised`} />
              </p>
              {r.said && r.said.toLowerCase().replace(/[^a-z ]/g, "") !== r.text.toLowerCase().replace(/[^a-z ]/g, "") && (
                <p className="mb-1 pl-4 text-xs text-muted">You said: “{r.said}”</p>
              )}
              <div className="flex flex-wrap items-center gap-2 pl-4">
                {r.scores && (
                  <ScoreChips
                    scores={{
                      accuracy: r.scores.accuracy,
                      complete: r.scores.completeness,
                      fluency: r.scores.fluency,
                      prosody: r.scores.prosody,
                    }}
                  />
                )}
                <PlayButton src={blobUrls[n] ?? null} label="You" />
              </div>
            </li>
          ))}
        </ol>
      </Card>
      <NextButton onNext={onNext} isLast={isLast} />
    </div>
  );
}
