"use client";
import { useEffect, useRef, useState } from "react";
import { DiscussionContent, EmailContent } from "@/lib/bank/tasks/writing";
import { countWords } from "@/lib/bank/text";
import { clearDraft, loadDraft, saveDraft } from "@/lib/local-db";
import { useOnline } from "../online-banner";
import { buttonClass } from "../ui";
import type { PlayerProps } from "./types";
import { NextButton } from "./next-button";
import { WritingFeedback, type WritingScoreView } from "./writing-feedback";

const fmt = (s: number) => `${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;

/**
 * Writing — Email / Academic Discussion: timer, live word count, IndexedDB
 * drafts (plan §5 offline), then rubric scoring via /api/writing/score.
 */
export function WritingPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const isEmail = item.task_type === "write_email";
  const email = isEmail ? EmailContent.parse(item.content) : null;
  const disc = !isEmail ? DiscussionContent.parse(item.content) : null;
  const limit = (email ?? disc)!.time_limit_sec;

  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [state, setState] = useState<"writing" | "scoring" | "done" | "error">("writing");
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState<WritingScoreView | null>(null);
  const online = useOnline();
  const started = useRef<number | null>(null);

  useEffect(() => {
    loadDraft(item.id).then((d) => {
      // never let a late-arriving draft overwrite text typed meanwhile
      setText((t) => (t ? t : d));
      setLoaded(true);
    });
  }, [item.id]);
  useEffect(() => {
    if (!loaded || state !== "writing") return;
    const t = setTimeout(() => saveDraft(item.id, text), 800);
    return () => clearTimeout(t);
  }, [text, loaded, item.id, state]);
  useEffect(() => {
    if (state !== "writing") return;
    started.current ??= Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - (started.current ?? Date.now())) / 1000)), 1000);
    return () => clearInterval(t);
  }, [state]);

  const words = countWords(text);
  const left = limit - elapsed;

  const submit = async () => {
    if (exam) {
      // exam: hand the text over; the runner scores it in the background
      await clearDraft(item.id);
      await onSubmit({ userAnswer: { text, elapsed_sec: elapsed }, score: { correct: 0, total: 0, marks: [], errors: [] }, scores: { pending: true } });
      return;
    }
    setState("scoring");
    setError(null);
    const res = await fetch("/api/writing/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: item.id, response: text }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setState("error");
      setError(
        !res
          ? "You're offline — your draft is saved on this device. Submit again when you're back online."
          : body.error === "budget_exceeded"
            ? "Today's AI budget is used up. Your draft is saved; you can submit it tomorrow or raise the limit in Settings."
            : body.message ?? `Scoring failed (${body.error ?? res.status}). Your draft is saved — try again.`,
      );
      return;
    }
    const s = body as WritingScoreView;
    setScore(s);
    setState("done");
    await clearDraft(item.id);
    await onSubmit({
      userAnswer: { text, elapsed_sec: elapsed },
      score: {
        correct: 0,
        total: 0,
        marks: [],
        errors: s.errors.map((e) => ({ category: `writing_${e.category}`, detail: { quote: e.quote, correction: e.correction } })),
      },
      scores: { band: s.band, runs: s.runs, subscores: s.subscores, word_count: s.word_count },
      feedback: s,
    });
  };

  return (
    <div className="max-w-3xl space-y-5">
      {email && (
        <section className="rounded-xl border border-border bg-surface p-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Write an email · about 7 minutes</p>
          <p className="mb-3">{email.scenario}</p>
          <p className="mb-2 text-sm">
            Write an email to <span className="font-medium">{email.recipient_name}</span> ({email.recipient_role}). In your email:
          </p>
          <ul className="list-disc space-y-1 pl-5">{email.task_points.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </section>
      )}
      {disc && (
        <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            Academic discussion · {disc.course} · 10 minutes · 100+ words
          </p>
          <div>
            <p className="text-sm font-medium">{disc.professor_name}</p>
            <p>{disc.professor_post}</p>
          </div>
          {disc.students.map((s) => (
            <div key={s.name} className="rounded-lg bg-surface-2 p-3">
              <p className="text-sm font-medium">{s.name}</p>
              <p className="text-[15px]">{s.post}</p>
            </div>
          ))}
        </section>
      )}

      {state !== "done" ? (
        <div>
          <textarea
            aria-label="Your response"
            className="min-h-64 w-full rounded-xl border border-border bg-surface p-4 text-[16px] leading-relaxed outline-none focus:border-accent"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={state === "scoring" || !loaded}
            spellCheck={false}
            autoCorrect="off"
            placeholder={isEmail ? "Dear …" : "Write your post…"}
          />
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className={`tabular ${!isEmail && words < 100 ? "text-warn" : "text-muted"}`}>{words} words</span>
            <span className={`tabular ${left < 0 ? "text-bad" : left < 60 ? "text-warn" : "text-muted"}`}>
              {left >= 0 ? `${fmt(left)} left` : `${fmt(left)} over time`}
            </span>
            <span className="text-xs text-muted">Draft saved on this device</span>
            <button
              className={`${buttonClass.primary} ml-auto`}
              onClick={submit}
              disabled={state === "scoring" || words < 10 || !online}
            >
              {state === "scoring" ? "Scoring… (~30 s)" : exam ? "Submit & continue" : "Submit for scoring"}
            </button>
          </div>
          {left < 0 && state === "writing" && (
            <p className="mt-2 text-sm text-warn">Time is up — on the real test your text would be submitted now.</p>
          )}
          {error && <p className="mt-3 text-sm text-warn">{error}</p>}
        </div>
      ) : (
        score && (
          <>
            <WritingFeedback score={score} original={text} />
            <NextButton onNext={onNext} isLast={isLast} />
          </>
        )
      )}
    </div>
  );
}
