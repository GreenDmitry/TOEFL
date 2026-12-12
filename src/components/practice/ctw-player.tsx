"use client";
import { useRef, useState } from "react";
import { CtwContent, CtwExplanation, CtwKey } from "@/lib/bank/tasks/complete-the-words";
import { scoreCtw, type ObjectiveScore } from "@/lib/practice/score";
import { buttonClass } from "../ui";
import type { PlayerProps } from "./types";
import { NextButton } from "./next-button";

/** Reading — Complete the Words: inline inputs, auto-advance, case-insensitive check. */
export function CtwPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const content = CtwContent.parse(item.content);
  const key = CtwKey.parse(item.answer_key);
  const expl = CtwExplanation.safeParse(item.explanation);
  const blanks = content.segments.filter((s) => s.type === "blank");
  const [values, setValues] = useState<string[]>(() => blanks.map(() => ""));
  const [result, setResult] = useState<ObjectiveScore | null>(null);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const submit = async () => {
    if (result) return;
    const s = scoreCtw(key, values, expl.success ? expl.data.blanks : []);
    setResult(s);
    await onSubmit({ userAnswer: { blanks: values }, score: s });
  };

  return (
    <div>
      <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">Fill in the missing letters</p>
      <h2 className="mb-3 text-lg font-semibold">{content.title}</h2>
      <p className="text-[17px] leading-[2.3]">
        {content.segments.map((s, i) => {
          if (s.type === "text") return <span key={i}>{s.text}</span>;
          const n = s.id;
          const k = key.blanks[n];
          const ok = result?.marks[n];
          return (
            <span key={i} className="whitespace-nowrap">
              <span className="font-medium">{s.prefix}</span>
              {result ? (
                <span className={`rounded px-0.5 font-medium ${ok ? "bg-good/15 text-good" : "bg-bad/15 text-bad"}`}>
                  {ok ? values[n] : k.answer}
                </span>
              ) : (
                <input
                  ref={(el) => {
                    refs.current[n] = el;
                  }}
                  aria-label={`Blank ${n + 1}: ${s.prefix}, ${s.missing} letters missing`}
                  value={values[n]}
                  maxLength={s.missing}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  style={{ width: `${s.missing + 1.2}ch` }}
                  className="mx-px rounded-md border border-border bg-surface-2 px-1 py-0 font-mono text-[16px] tracking-wide outline-none focus:border-accent"
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^\p{L}]/gu, "");
                    setValues((old) => old.map((x, j) => (j === n ? v : x)));
                    if (v.length >= s.missing) refs.current[n + 1]?.focus();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submit();
                    } else if (e.key === "Backspace" && !values[n]) refs.current[n - 1]?.focus();
                  }}
                />
              )}
            </span>
          );
        })}
      </p>

      {!result ? (
        <div className="mt-6 flex items-center gap-3">
          <button className={buttonClass.primary} onClick={submit}>
            {exam ? "Submit & continue" : "Check answers"}
          </button>
          <span className="text-xs text-muted">{values.filter(Boolean).length} / {blanks.length} filled · Enter to check</span>
        </div>
      ) : (
        <div className="mt-6">
          <p className="mb-3 text-sm font-medium">
            {result.correct} / {result.total} correct
          </p>
          {expl.success && result.correct < result.total && (
            <ul className="mb-5 space-y-2 text-sm">
              {key.blanks.map((b, i) =>
                result.marks[i] ? null : (
                  <li key={b.id} className="rounded-lg border border-border bg-surface-2 p-3">
                    <span className="font-medium">{b.word}</span>
                    {values[i] && <span className="text-muted"> — you wrote “{blanks[i].type === "blank" ? blanks[i].prefix : ""}{values[i]}”</span>}
                    <span className="block text-muted">{expl.data.blanks.find((x) => x.id === b.id)?.note}</span>
                  </li>
                ),
              )}
            </ul>
          )}
          <NextButton onNext={onNext} isLast={isLast} />
        </div>
      )}
    </div>
  );
}
