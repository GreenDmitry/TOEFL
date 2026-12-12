"use client";
import { useState } from "react";
import { BasContent, BasExplanation, BasKey } from "@/lib/bank/tasks/build-a-sentence";
import { scoreBas, type ObjectiveScore } from "@/lib/practice/score";
import { buttonClass } from "../ui";
import type { PlayerProps } from "./types";
import { NextButton } from "./next-button";

/**
 * Writing — Build a Sentence: tap a tile to place it, tap a placed tile to
 * remove it; on desktop placed tiles can also be dragged to reorder.
 */
export function BasPlayer({ item, onSubmit, onNext, isLast, exam }: PlayerProps) {
  const content = BasContent.parse(item.content);
  const key = BasKey.parse(item.answer_key);
  const expl = BasExplanation.safeParse(item.explanation);
  const [placed, setPlaced] = useState<number[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [result, setResult] = useState<ObjectiveScore | null>(null);
  const text = (id: number) => content.tiles.find((t) => t.id === id)?.text ?? "";
  const pool = content.tiles.filter((t) => !placed.includes(t.id));

  const submit = async () => {
    if (result || !placed.length) return;
    const s = scoreBas(key, placed, expl.success ? expl.data.focus : "");
    setResult(s);
    await onSubmit({ userAnswer: { order: placed }, score: s });
  };

  const sentence = (ids: number[]) => {
    const words = ids.map(text).join(" ");
    return words ? words[0].toUpperCase() + words.slice(1) + content.final_punct : "";
  };

  return (
    <div className="max-w-2xl">
      <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted">Make an appropriate sentence</p>
      <div className="mb-5 space-y-3">
        <div className="w-fit max-w-[85%] rounded-2xl rounded-tl-sm bg-surface-2 px-4 py-2.5">
          <p className="text-xs text-muted">{content.speaker_a}</p>
          <p>{content.context_line}</p>
        </div>
        <div
          className={`ml-auto flex min-h-14 w-[85%] flex-wrap items-center justify-end gap-2 rounded-2xl rounded-tr-sm border-2 border-dashed px-3 py-2.5 ${
            result ? (result.correct ? "border-good" : "border-bad") : "border-border"
          }`}
          aria-label="Your reply"
        >
          {placed.length === 0 && <span className="text-sm text-muted">Tap the words below to build the reply…</span>}
          {placed.map((id, i) => (
            <button
              key={id}
              draggable={!result}
              disabled={!!result}
              onDragStart={() => setDrag(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (drag === null || drag === i) return;
                setPlaced((p) => {
                  const next = [...p];
                  const [m] = next.splice(drag, 1);
                  next.splice(i, 0, m);
                  return next;
                });
                setDrag(null);
              }}
              onClick={() => setPlaced((p) => p.filter((x) => x !== id))}
              className="rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-[15px] active:scale-95"
            >
              {text(id)}
            </button>
          ))}
          {placed.length > 0 && <span className="text-lg">{content.final_punct}</span>}
        </div>
      </div>

      {!result && (
        <div className="mb-6 flex flex-wrap gap-2">
          {pool.map((t) => (
            <button
              key={t.id}
              onClick={() => setPlaced((p) => [...p, t.id])}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[15px] shadow-sm hover:bg-surface-2 active:scale-95"
            >
              {t.text}
            </button>
          ))}
        </div>
      )}

      {!result ? (
        <div className="flex gap-3">
          <button className={buttonClass.primary} onClick={submit} disabled={!placed.length}>
            {exam ? "Submit & continue" : "Check"}
          </button>
          <button className={buttonClass.ghost} onClick={() => setPlaced([])} disabled={!placed.length}>
            Clear
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className={`text-sm font-medium ${result.correct ? "text-good" : "text-bad"}`}>
            {result.correct ? "Correct" : "Not quite"}
          </p>
          {!result.correct && <p className="text-sm text-muted">Your reply: {sentence(placed)}</p>}
          <p className="text-sm">
            <span className="text-muted">Correct reply: </span>
            <span className="font-medium">{key.sentence}</span>
          </p>
          {expl.success && <p className="text-sm text-muted">Tests: {expl.data.focus}</p>}
          {key.distractor_ids.length > 0 && (
            <p className="text-sm text-muted">Extra tile not needed: “{text(key.distractor_ids[0])}”</p>
          )}
          <NextButton onNext={onNext} isLast={isLast} />
        </div>
      )}
    </div>
  );
}
