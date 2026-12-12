"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SrsGrade } from "@/lib/adaptive/srs";
import { prefetchAudio, saveReview, speak, type VocabRow } from "@/lib/vocab/client";
import { applyAnswer, buildExercise, checkTyped, masteryLabel, type Exercise, type VocabMode } from "@/lib/vocab/practice";
import { buttonClass, Card, inputClass } from "../ui";

type Verdict = "correct" | "typo" | "wrong";

/** One practice session over the chosen cards; a word answered wrongly comes back once at the end. */
export function PracticeRunner({ cards, deck, mode, onDone }: { cards: VocabRow[]; deck: VocabRow[]; mode: VocabMode; onDone: (r: { right: number; total: number }) => void }) {
  const [queue, setQueue] = useState<VocabRow[]>(cards);
  const [i, setI] = useState(0);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [right, setRight] = useState(0);
  const [answered, setAnswered] = useState(0);
  const retried = useRef(new Set<string>());
  const [live, setLive] = useState<Record<string, VocabRow>>(() => Object.fromEntries(cards.map((c) => [c.id, c])));
  const input = useRef<HTMLInputElement>(null);
  const card = queue[i];
  // built once per position, so the options don't reshuffle when the card's progress updates
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ex: Exercise | null = useMemo(() => (card ? buildExercise(live[card.id] ?? card, mode, deck) : null), [i, card, mode, deck]);

  useEffect(() => {
    if (ex && ex.kind !== "choose_ru") input.current?.focus();
  }, [ex]);
  // pronunciations of this card and the next two are fetched ahead of time
  useEffect(() => {
    for (const c of queue.slice(i, i + 3)) prefetchAudio(c.term);
  }, [queue, i]);

  const answer = async (v: Verdict) => {
    if (!ex || verdict) return;
    setVerdict(v);
    setAnswered((n) => n + 1);
    if (v !== "wrong") setRight((n) => n + 1);
    if (v === "correct" && ex.kind !== "choose_ru") speak(ex.card.term);
    const grade: SrsGrade = v === "correct" ? "good" : v === "typo" ? "hard" : "again";
    const cur = live[ex.card.id] ?? ex.card;
    const patch = applyAnswer(cur, grade, new Date());
    setLive((l) => ({ ...l, [cur.id]: { ...cur, ...patch } }));
    void saveReview(cur.id, patch);
    if (v === "wrong" && !retried.current.has(cur.id)) {
      retried.current.add(cur.id);
      setQueue((q) => [...q, cur]);
    }
  };

  const next = () => {
    if (i + 1 >= queue.length) return onDone({ right, total: answered });
    setI(i + 1);
    setVerdict(null);
    setChosen(null);
    setTyped("");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!ex) return;
      if (verdict && e.key === "Enter") {
        e.preventDefault();
        next();
      } else if (!verdict && ex.kind === "choose_ru" && /^[1-4]$/.test(e.key)) {
        const n = Number(e.key) - 1;
        setChosen(n);
        void answer(n === ex.answer ? "correct" : "wrong");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!ex) return null;
  const c = live[ex.card.id] ?? ex.card;
  const m = masteryLabel(c.mastery, c.correct + c.wrong > 0);

  return (
    <Card className="max-w-xl">
      <div className="mb-4 flex items-center gap-3 text-xs text-muted">
        <span className="tabular">
          {i + 1} / {queue.length}
        </span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full bg-accent" style={{ width: `${(i / queue.length) * 100}%` }} />
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${m.tone}`}>{m.label}</span>
      </div>

      {ex.kind === "choose_ru" && (
        <>
          <p className="mb-1 text-xs uppercase tracking-wide text-muted">Choose the translation</p>
          <p className="mb-1 flex items-center gap-2 text-2xl font-semibold">
            {ex.card.term}
            <button className="text-base text-muted hover:text-fg" onClick={() => speak(ex.card.term)} aria-label="Pronounce">
              🔊
            </button>
          </p>
          <p className="mb-4 text-xs text-muted">
            {ex.card.ipa} {ex.card.part_of_speech}
          </p>
          <div className="grid gap-2">
            {ex.options.map((o, k) => (
              <button
                key={k}
                disabled={!!verdict}
                onClick={() => {
                  setChosen(k);
                  void answer(k === ex.answer ? "correct" : "wrong");
                }}
                className={`rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${
                  verdict && k === ex.answer
                    ? "border-good bg-good/10"
                    : verdict && k === chosen
                      ? "border-bad bg-bad/10"
                      : "border-border hover:border-accent"
                }`}
              >
                <span className="mr-2 text-xs text-muted">{k + 1}</span>
                {o}
              </button>
            ))}
          </div>
        </>
      )}

      {ex.kind !== "choose_ru" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!verdict) void answer(checkTyped(typed, ex.card.term));
          }}
        >
          <p className="mb-1 text-xs uppercase tracking-wide text-muted">{ex.kind === "type_en" ? "Type the English word" : "Which word has this meaning?"}</p>
          <p className="mb-2 text-xl font-semibold">{ex.prompt}</p>
          {ex.hint && <p className="mb-4 text-sm italic text-muted">{ex.hint}</p>}
          <div className="flex gap-2">
            <input
              ref={input}
              className={`${inputClass} flex-1`}
              value={typed}
              disabled={!!verdict}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Your answer"
              placeholder={`${ex.card.term[0]}…  (${ex.card.term.length} letters)`}
              onChange={(e) => setTyped(e.target.value)}
            />
            {!verdict && (
              <button className={buttonClass.primary} type="submit">
                Check
              </button>
            )}
          </div>
          {!verdict && (
            <button type="button" className="mt-2 text-xs text-muted hover:text-fg" onClick={() => void answer("wrong")}>
              I don&apos;t know
            </button>
          )}
        </form>
      )}

      {verdict && (
        <div className="mt-5 space-y-2 border-t border-border pt-4 text-sm">
          <p className={`font-semibold ${verdict === "wrong" ? "text-bad" : "text-good"}`}>
            {verdict === "correct" ? "Correct!" : verdict === "typo" ? "Almost — check the spelling" : "Not quite"}
          </p>
          <p>
            <span className="text-lg font-semibold">{ex.card.term}</span> <span className="text-muted">{ex.card.ipa}</span> — {ex.card.translation_ru}
          </p>
          <p className="text-muted">{ex.card.definition}</p>
          {ex.card.examples?.[0] && <p className="italic text-muted">“{ex.card.examples[0]}”</p>}
          <button className={buttonClass.primary} onClick={next} autoFocus>
            {i + 1 >= queue.length ? "Finish" : "Next"} <span className="text-xs opacity-70">↵</span>
          </button>
        </div>
      )}
    </Card>
  );
}
