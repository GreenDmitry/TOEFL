"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { focusSpec } from "@config/focus";
import { CEFR_LEVELS, TASK_SPECS, type CefrLevel, type TaskType } from "@config/exam";
import {
  fetchItemById,
  fetchNextItem,
  finishAttempt,
  generateOnDemand,
  saveResponse,
  startAttempt,
  updateAttemptMeta,
  type BankItem,
} from "@/lib/practice/client";
import { GenerateProgress } from "./generate-progress";
import { draftItemIds } from "@/lib/local-db";
import { buttonClass, Card } from "../ui";
import { SplitLayout } from "../app-shell";
import { CtwPlayer } from "./ctw-player";
import { McqPlayer } from "./mcq-player";
import { BasPlayer } from "./bas-player";
import { WritingPlayer } from "./writing-player";
import { ListeningPlayer, useReplay } from "./listening-player";
import { setReplayPref } from "@/lib/audio/client";
import type { PlayerProps, PlayerResult } from "./types";

const PLAYERS: Partial<Record<TaskType, (p: PlayerProps) => React.ReactNode>> = {
  complete_the_words: CtwPlayer,
  read_daily_life: McqPlayer,
  read_academic_passage: McqPlayer,
  build_a_sentence: BasPlayer,
  write_email: WritingPlayer,
  write_academic_discussion: WritingPlayer,
  listen_choose_response: ListeningPlayer,
  listen_conversation: ListeningPlayer,
  listen_announcement: ListeningPlayer,
  listen_academic_talk: ListeningPlayer,
};

const DEFAULT_COUNT: Partial<Record<TaskType, number>> = {
  complete_the_words: 2,
  read_daily_life: 3,
  read_academic_passage: 1,
  build_a_sentence: 10,
  write_email: 1,
  write_academic_discussion: 1,
  listen_choose_response: 8,
  listen_conversation: 2,
  listen_announcement: 2,
  listen_academic_talk: 1,
};

// Timing helpers live outside the component (event-handler use only).
const nowMs = () => performance.now();
const msSince = (t: number) => performance.now() - t;

type Phase = "setup" | "loading" | "empty" | "generating" | "playing" | "summary" | "error";

/**
 * Quick practice by task type (plan §5.9): untimed drill with feedback after
 * each item; stored as an attempt (mode "drill") so it appears in History.
 */
export function PracticeSession({ taskType }: { taskType: TaskType }) {
  const spec = TASK_SPECS[taskType];
  const Player = PLAYERS[taskType]!;
  const params = useSearchParams();
  const replay = useReplay();
  const focus = params.get("focus");
  const fspec = focusSpec(focus);
  /** an item generated on demand from the practice hub: start with it right away */
  const startItemId = params.get("item");
  const [level, setLevel] = useState<CefrLevel>("C1");
  const [count, setCount] = useState(DEFAULT_COUNT[taskType] ?? 3);
  const [phase, setPhase] = useState<Phase>("setup");
  const [message, setMessage] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [item, setItem] = useState<BankItem | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<{ correct: number; total: number; band?: number }[]>([]);
  const [unseenLeft, setUnseenLeft] = useState<number | null>(null);
  const [usedAvailable, setUsedAvailable] = useState(0);
  /** set once the user agrees to reuse already-used items in this session */
  const [allowSeen, setAllowSeen] = useState(false);
  const usedIds = useRef<string[]>([]);
  const itemStart = useRef(0);

  const play = (it: BankItem) => {
    usedIds.current.push(it.id);
    setItem(it);
    itemStart.current = nowMs();
    setPhase("playing");
  };

  const load = useCallback(
    async (lvl: CefrLevel, reuse = allowSeen) => {
      setPhase("loading");
      try {
        // Writing: resume a prompt with an unfinished draft on this device first.
        const prefer = spec.section === "writing" && taskType !== "build_a_sentence" ? await draftItemIds() : [];
        const r = await fetchNextItem(taskType, lvl, usedIds.current, prefer, fspec ? focus : null, reuse);
        setUnseenLeft(r.unseenLeft);
        setUsedAvailable(r.usedAvailable);
        if (!r.item) return setPhase("empty");
        play(r.item);
      } catch (e) {
        setMessage(String((e as Error).message));
        setPhase("error");
      }
    },
    [taskType, spec.section, fspec, focus, allowSeen],
  );

  const start = async (first?: BankItem) => {
    setPhase("loading");
    try {
      setAttemptId(await startAttempt(spec.section, taskType, level));
      setIndex(0);
      setResults([]);
      usedIds.current = [];
      if (first) play(first);
      else await load(level);
    } catch (e) {
      setMessage(String((e as Error).message));
      setPhase("error");
    }
  };

  // Opened from "Generate new exercise": start a one-item session with that item.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!startItemId || autoStarted.current) return;
    autoStarted.current = true;
    fetchItemById(startItemId).then((it) => {
      if (!it) return;
      setLevel(it.cefr_level);
      setCount(1);
      start(it);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once for the given item
  }, [startItemId]);

  const generate = async () => {
    setPhase("generating");
    setMessage(null);
    const r = await generateOnDemand({ taskType, level, focus: fspec ? focus : null });
    if (!r.ok) {
      setMessage(r.message);
      return setPhase("empty");
    }
    const it = await fetchItemById(r.itemId);
    if (it) play(it);
    else await load(level);
  };

  const reuseUsed = async () => {
    setAllowSeen(true);
    await load(level, true);
  };

  const onSubmit = async (r: PlayerResult) => {
    if (!attemptId || !item) return;
    const band = typeof r.scores?.band === "number" ? (r.scores.band as number) : undefined;
    const next = [...results, { correct: r.score.correct, total: r.score.total, band }];
    setResults(next);
    try {
      await saveResponse({
        attemptId,
        item,
        userAnswer: r.userAnswer,
        isCorrect: r.score.total ? r.score.correct === r.score.total : null,
        timeMs: msSince(itemStart.current),
        scores: r.scores ?? { correct: r.score.correct, total: r.score.total, marks: r.score.marks },
        feedback: r.feedback,
        errors: r.score.errors,
      });
      // Keep the running result on the attempt, so unfinished sessions still show it in History.
      await updateAttemptMeta(attemptId, summaryMeta(next));
    } catch (e) {
      setMessage(`Saving failed: ${(e as Error).message}`);
    }
  };

  const summaryMeta = (rs: typeof results) => {
    const bands = rs.map((r) => r.band).filter((b): b is number => b !== undefined);
    return {
      task_type: taskType,
      level,
      ...(fspec ? { focus } : {}),
      items: rs.length,
      correct: rs.reduce((s, r) => s + r.correct, 0),
      total: rs.reduce((s, r) => s + r.total, 0),
      ...(bands.length ? { band: bands.reduce((a, b) => a + b, 0) / bands.length } : {}),
    };
  };

  const onNext = async () => {
    if (index + 1 >= count) {
      if (attemptId) await finishAttempt(attemptId, summaryMeta(results));
      setPhase("summary");
      return;
    }
    setIndex((i) => i + 1);
    await load(level);
  };

  if (phase === "setup")
    return (
      <Card className="max-w-xl">
        {fspec ? (
          <div className="mb-4 rounded-lg border border-accent bg-accent-soft px-3 py-2.5 text-sm">
            <p className="font-medium">Targeted drill: {fspec.label}</p>
            <p className="text-muted">
              Items are chosen because they train this weak spot.{" "}
              <Link href={`/practice/${taskType}`} className="text-accent hover:underline">
                Practise everything instead
              </Link>
            </p>
          </div>
        ) : null}
        <p className="mb-4 text-sm text-muted">{spec.summary}</p>
        <div className="mb-4">
          <p className="mb-1.5 text-sm">Level</p>
          <div role="radiogroup" className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
            {CEFR_LEVELS.map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={level === l}
                onClick={() => setLevel(l)}
                className={`rounded-md px-4 py-1.5 text-sm ${level === l ? "bg-surface font-medium shadow-sm" : "text-muted"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <label className="mb-5 block text-sm">
          Items in this session
          <input
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
            className="ml-3 w-20 rounded-lg border border-border bg-surface px-2 py-1"
          />
        </label>
        <button className={buttonClass.primary} onClick={() => start()}>
          Start
        </button>
      </Card>
    );

  if (phase === "summary") {
    const correct = results.reduce((s, r) => s + r.correct, 0);
    const total = results.reduce((s, r) => s + r.total, 0);
    const bands = results.map((r) => r.band).filter((b): b is number => b !== undefined);
    return (
      <Card className="max-w-xl">
        <p className="mb-1 text-sm text-muted">Session complete · {level}</p>
        {total > 0 && (
          <p className="tabular mb-2 text-3xl font-semibold">
            {correct} / {total} <span className="text-base font-normal text-muted">({Math.round((correct / total) * 100)}%)</span>
          </p>
        )}
        {bands.length > 0 && (
          <p className="tabular mb-2 text-3xl font-semibold">Band {(bands.reduce((a, b) => a + b, 0) / bands.length).toFixed(1)}</p>
        )}
        <p className="mb-5 text-sm text-muted">Saved to History. Mistakes were added to your weak-spots log.</p>
        <div className="flex flex-wrap gap-3">
          <button className={buttonClass.primary} onClick={() => setPhase("setup")}>
            Practise again
          </button>
          <Link href="/history" className={buttonClass.secondary}>
            History
          </Link>
          <Link href="/practice" className={buttonClass.ghost}>
            All task types
          </Link>
        </div>
      </Card>
    );
  }

  const side = (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
      <div className="flex justify-between">
        <span className="text-muted">Item</span>
        <span className="tabular">
          {Math.min(index + 1, count)} / {count}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-accent" style={{ width: `${(index / count) * 100}%` }} />
      </div>
      <div className="flex justify-between">
        <span className="text-muted">Level</span>
        <span>{level}</span>
      </div>
      {results.some((r) => r.total) && (
        <div className="flex justify-between">
          <span className="text-muted">Score</span>
          <span className="tabular">
            {results.reduce((s, r) => s + r.correct, 0)} / {results.reduce((s, r) => s + r.total, 0)}
          </span>
        </div>
      )}
      {unseenLeft !== null && (
        <div className="flex justify-between">
          <span className="text-muted">New items left</span>
          <span className="tabular">{unseenLeft}</span>
        </div>
      )}
      {spec.section === "listening" && (
        <label className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <span>
            <span className="block">Practice replay</span>
            <span className="text-xs text-muted">{replay ? "Replay allowed" : "Play once, like the test"}</span>
          </span>
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={replay} onChange={(e) => setReplayPref(e.target.checked)} />
        </label>
      )}
      <p className="hidden border-t border-border pt-3 text-xs text-muted lg:block">
        Shortcuts: <kbd>1–4</kbd> choose · <kbd>Enter</kbd> check / next
        {spec.section === "listening" && <> · <kbd>Space</kbd> play{replay ? " / pause" : ""}</>}
      </p>
    </div>
  );

  // Mobile: a slim progress bar instead of the full side panel.
  const mobileBar = (
    <div className="mb-4 flex items-center gap-3 text-xs text-muted lg:hidden">
      <span className="tabular">
        {Math.min(index + 1, count)}/{count}
      </span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-accent" style={{ width: `${(index / count) * 100}%` }} />
      </div>
      <span>{level}</span>
      {results.some((r) => r.total) && (
        <span className="tabular">
          {results.reduce((s, r) => s + r.correct, 0)}/{results.reduce((s, r) => s + r.total, 0)} correct
        </span>
      )}
    </div>
  );

  return (
    <SplitLayout side={<div className="hidden lg:block">{side}</div>}>
      {mobileBar}
      {message && <p className="mb-4 text-sm text-warn">{message}</p>}
      {phase === "loading" && <div className="h-40 animate-pulse rounded-xl bg-surface-2" />}
      {phase === "error" && <p className="text-sm text-bad">Something went wrong: {message}</p>}
      {phase === "generating" && (
        <Card className="max-w-lg">
          <p className="mb-4 font-medium">Creating a new {fspec ? `${fspec.label.toLowerCase()} ` : ""}exercise for you…</p>
          <GenerateProgress audio={spec.section === "listening" || spec.section === "speaking"} />
        </Card>
      )}
      {phase === "empty" && (
        <Card className="max-w-lg">
          <p className="mb-1 text-lg font-semibold">
            {fspec ? `You've done every ${level} item for “${fspec.label}”` : `You've done every ${level} exercise of this type`}
          </p>
          <p className="mb-5 text-sm text-muted">
            Should I generate a new one? It takes about 15–90 seconds and is checked by a second AI before you see it
            (charged to the item-bank budget).
            {usedAvailable > 0 && ` Or practise one you've already done (${usedAvailable} available).`}
          </p>
          <div className="flex flex-wrap gap-3">
            <button className={buttonClass.primary} onClick={generate}>
              {fspec ? `Yes, generate a ${fspec.label.toLowerCase()} exercise` : "Yes, generate a new one"}
            </button>
            {usedAvailable > 0 && (
              <button className={buttonClass.secondary} onClick={reuseUsed}>
                Use a previous one (random)
              </button>
            )}
            <button className={buttonClass.ghost} onClick={() => setPhase("setup")}>
              Change level
            </button>
          </div>
        </Card>
      )}
      {phase === "playing" && item && (
        <Player key={item.id} item={item} onSubmit={onSubmit} onNext={onNext} isLast={index + 1 >= count} />
      )}
    </SplitLayout>
  );
}
