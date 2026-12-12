"use client";
import { useEffect, useState } from "react";
import { McqContent, McqExplanation, McqKey } from "@/lib/bank/tasks/mcq";
import { scoreMcq, type ObjectiveScore } from "@/lib/practice/score";
import { buttonClass } from "../ui";
import type { PlayerProps } from "./types";
import { NextButton } from "./next-button";

const QTYPE: Record<string, string> = {
  main_idea: "Main idea",
  detail: "Detail",
  inference: "Inference",
  vocabulary_in_context: "Vocabulary",
  author_purpose: "Author's purpose",
  purpose: "Purpose",
};

/** Reading — Daily Life / Academic Passage: text + MCQ set. Keys 1–4 choose, Enter moves on. */
export function McqPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const content = McqContent.parse(item.content);
  const key = McqKey.parse(item.answer_key);
  const expl = McqExplanation.safeParse(item.explanation);
  const [answers, setAnswers] = useState<(number | null)[]>(() => content.questions.map(() => null));
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<ObjectiveScore | null>(null);

  const submit = async () => {
    if (result) return;
    const s = scoreMcq(content, key, answers);
    setResult(s);
    await onSubmit({ userAnswer: { answers }, score: s });
  };

  useEffect(() => {
    if (result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[1-4]$/.test(e.key)) {
        const opt = Number(e.key) - 1;
        setAnswers((a) => a.map((x, i) => (i === current ? opt : x)));
        // same as tapping an option: move on to the next question
        setCurrent((c) => Math.min(content.questions.length - 1, c + 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (current < content.questions.length - 1) setCurrent((c) => c + 1);
        else submit();
      } else if (e.key === "ArrowDown") setCurrent((c) => Math.min(content.questions.length - 1, c + 1));
      else if (e.key === "ArrowUp") setCurrent((c) => Math.max(0, c - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const answered = answers.filter((a) => a !== null).length;
  // Phones/tablets: long passages get a Passage | Questions switch (no scrolling back up to re-read).
  const long = item.task_type === "read_academic_passage";
  const [view, setView] = useState<"passage" | "questions">("passage");
  const hideOnSmall = (v: "passage" | "questions") => (long && view !== v ? "hidden xl:block" : "");
  const show = (v: "passage" | "questions") => {
    setView(v);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {long && (
        // solid band glued to the bottom of the app header (incl. the Dynamic Island inset): no text shows through
        <div className="sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-10 -mx-4 -mb-3 -mt-3 bg-bg/95 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10 xl:hidden">
          <div
            role="tablist"
            aria-label="Passage or questions"
            className="grid grid-cols-2 rounded-xl border border-border bg-surface p-1 shadow-sm"
          >
            {(["passage", "questions"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => show(v)}
                className={`rounded-lg py-2 text-sm transition-colors ${view === v ? "bg-accent font-semibold text-accent-fg" : "text-muted"}`}
              >
                {v === "passage"
                  ? "Passage"
                  : `Questions · ${result ? `${result.correct}/${result.total}` : `${answered}/${content.questions.length}`}`}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* two columns: the passage stays in view and scrolls on its own, independently of the questions */}
      <article
        className={`${hideOnSmall("passage")} scrollbar-thin rounded-xl border border-border bg-surface p-5 xl:sticky xl:top-8 xl:max-h-[calc(100dvh-4rem)] xl:self-start xl:overflow-y-auto xl:overscroll-contain`}
      >
        {content.genre && <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">{content.genre.replace("_", " ")}</p>}
        <h2 className="mb-3 text-lg font-semibold">{content.title}</h2>
        <div className="whitespace-pre-line text-[16px] leading-relaxed">{content.text}</div>
        {long && (
          <button className={`${buttonClass.primary} mt-5 w-full xl:hidden`} onClick={() => show("questions")}>
            Go to the questions →
          </button>
        )}
      </article>

      <div className={`${hideOnSmall("questions")} space-y-5`}>
        {content.questions.map((q, qi) => {
          const mine = answers[qi];
          return (
            <fieldset
              key={q.id}
              onClick={() => setCurrent(qi)}
              className={`rounded-xl border p-4 ${!result && qi === current ? "border-accent" : "border-border"} bg-surface`}
            >
              <legend className="sr-only">Question {qi + 1}</legend>
              <p className="mb-1 text-xs text-muted" data-no-lookup>
                Question {qi + 1} · {QTYPE[q.type] ?? q.type}
              </p>
              <p className="mb-3 font-medium">{q.stem}</p>
              <div className="grid gap-2">
                {q.options.map((o, oi) => {
                  const isKey = result && key.answers[qi] === oi;
                  const wrongPick = result && mine === oi && !isKey;
                  return (
                    <label
                      key={oi}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-[15px] ${
                        isKey
                          ? "border-good bg-good/10"
                          : wrongPick
                            ? "border-bad bg-bad/10"
                            : mine === oi
                              ? "border-accent bg-accent-soft"
                              : "border-border hover:bg-surface-2"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q${qi}`}
                        className="sr-only"
                        disabled={!!result}
                        checked={mine === oi}
                        onChange={() => {
                          setAnswers((a) => a.map((x, i) => (i === qi ? oi : x)));
                          setCurrent(Math.min(content.questions.length - 1, qi + 1));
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
                    <span className={`font-medium ${result.marks[qi] ? "text-good" : "text-bad"}`}>
                      {result.marks[qi] ? "Correct. " : "Incorrect. "}
                    </span>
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
            <button className={buttonClass.primary} onClick={submit} disabled={answered === 0}>
              {exam ? "Submit & continue" : "Check answers"}
            </button>
            <span className="text-xs text-muted">
              {answered} / {content.questions.length} answered · keys 1–4, Enter
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <span className="text-sm font-medium">
              {result.correct} / {result.total} correct
            </span>
            <NextButton onNext={onNext} isLast={isLast} />
          </div>
        )}
      </div>
    </div>
  );
}
