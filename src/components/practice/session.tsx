"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { focusSpec } from "@config/focus";
import { CEFR_LEVELS, TASK_SPECS, type CefrLevel, type TaskType } from "@config/exam";
import {
  abandonAttempt,
  deleteAttempt,
  isMissingAttempt,
  attemptItemIds,
  fetchItemById,
  fetchNextItem,
  finishAttempt,
  listPaused,
  saveProgress,
  saveResponse,
  startAttemptWithMeta,
  updateAttemptMeta,
  type BankItem,
  type PausedAttempt,
} from "@/lib/practice/client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { draftItemIds } from "@/lib/local-db";
import { setReplayPref } from "@/lib/audio/client";
import { buttonClass, Card } from "../ui";
import { SplitLayout } from "../app-shell";
import { useJobs } from "../jobs/jobs-provider";
import { CtwPlayer } from "./ctw-player";
import { TaskGuide } from "./task-guide";
import { RulesNote } from "../rules-note";
import { AUTO_RULES } from "@/lib/exam/rules";
import { backfillSkills, loadSkills, recordOutcome, type Skills } from "@/lib/adaptive/skill-client";
import { autoTarget, CALIBRATED_AFTER, viewOf } from "@/lib/adaptive/skill";
import type { AbilityState } from "@/lib/adaptive/elo";
import { LEVEL_BASE } from "@/lib/bank/types";
import { McqPlayer } from "./mcq-player";
import { BasPlayer } from "./bas-player";
import { WritingPlayer } from "./writing-player";
import { ListeningPlayer, useReplay } from "./listening-player";
import { RepeatPlayer } from "../speaking/repeat-player";
import { InterviewPlayer } from "../speaking/interview-player";
import { GenerateProgress } from "./generate-progress";
import type { PlayerProps, PlayerResult } from "./types";

export const PLAYERS: Partial<Record<TaskType, (p: PlayerProps) => React.ReactNode>> = {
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
  listen_and_repeat: RepeatPlayer,
  take_an_interview: InterviewPlayer,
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

// Side panel visibility, remembered on this device.
const PANEL_KEY = "session-panel-hidden";
const subPanel = (cb: () => void) => {
  window.addEventListener("session-panel", cb);
  return () => window.removeEventListener("session-panel", cb);
};
const getPanelHidden = () => {
  try {
    return localStorage.getItem(PANEL_KEY) === "1";
  } catch {
    return false;
  }
};
const setPanelHidden = (v: boolean) => {
  localStorage.setItem(PANEL_KEY, v ? "1" : "0");
  window.dispatchEvent(new Event("session-panel"));
};

type Phase = "setup" | "loading" | "empty" | "waiting" | "playing" | "summary" | "error";
type Result = { correct: number; total: number; band?: number };

/**
 * Quick practice by task type (plan §5.9): untimed drill with feedback after
 * each item; stored as an attempt (mode "drill") so it appears in History.
 * Progress is saved on the attempt, so leaving the page pauses the session and
 * it can be continued later (also on another device).
 */
export function PracticeSession({ taskType }: { taskType: TaskType }) {
  const spec = TASK_SPECS[taskType];
  const Player = PLAYERS[taskType]!;
  const params = useSearchParams();
  const replay = useReplay();
  const jobs = useJobs();
  const panelHidden = useSyncExternalStore(subPanel, getPanelHidden, () => false);

  const startItemId = params.get("item");
  const retakeId = params.get("retake");
  const resumeId = params.get("resume");
  const [focus, setFocus] = useState<string | null>(params.get("focus"));
  const fspec = focusSpec(focus);

  const [level, setLevel] = useState<CefrLevel>("C1");
  // Auto level (Elo): chosen per item from the skill estimate
  const [auto, setAuto] = useState(false);
  const [skills, setSkills] = useState<Skills>(new Map());
  const skillsRef = useRef<Skills>(new Map());
  const levelTouched = useRef(false); // a level the user picked always wins over the Auto preselect
  const [count, setCount] = useState(Number(params.get("n")) || DEFAULT_COUNT[taskType] || 3);
  const [phase, setPhase] = useState<Phase>("setup");
  const [message, setMessage] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const router = useRouter();
  const [item, setItem] = useState<BankItem | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [unseenLeft, setUnseenLeft] = useState<number | null>(null);
  const [usedAvailable, setUsedAvailable] = useState(0);
  const [allowSeen, setAllowSeen] = useState(false);
  const [queue, setQueue] = useState<string[] | null>(null);
  const [batchId, setBatchId] = useState<string | null>(params.get("batch"));
  const [paused, setPaused] = useState<PausedAttempt | null>(null);
  const [retakeOf, setRetakeOf] = useState<string | null>(null);
  const usedIds = useRef<string[]>([]);
  const itemStart = useRef(0);
  const batch = jobs.batch(batchId);

  // Mirror of the session state for persistence from async handlers.
  const S = useRef({ level, count, index, results, allowSeen, queue, batchId, focus, attemptId, auto });
  useEffect(() => {
    S.current = { level, count, index, results, allowSeen, queue, batchId, focus, attemptId, auto };
  });
  // skill estimates (built from History the first time); Auto is preselected once calibrated
  useEffect(() => {
    backfillSkills()
      .then((sk) => {
        skillsRef.current = sk;
        setSkills(sk);
        const mine = sk.get(taskType);
        if (mine && mine.n >= CALIBRATED_AFTER && !levelTouched.current && !resumeId && !retakeId && !startItemId) setAuto(true);
      })
      .catch(() => {});
  }, [taskType, resumeId, retakeId, startItemId]);

  const persist = useCallback(async (currentItemId: string | null, over: Partial<typeof S.current> = {}) => {
    const s = { ...S.current, ...over };
    if (!s.attemptId) return;
    await saveProgress(s.attemptId, {
      task_type: taskType,
      level: s.level,
      count: s.count,
      index: s.index,
      results: s.results,
      current_item_id: currentItemId,
      used_ids: usedIds.current,
      focus: s.focus,
      allow_seen: s.allowSeen,
      queue: s.queue ?? undefined,
      batch: s.batchId,
    }).catch(() => {});
  }, [taskType]);

  const play = useCallback(
    (it: BankItem) => {
      if (!usedIds.current.includes(it.id)) usedIds.current.push(it.id);
      setItem(it);
      itemStart.current = nowMs();
      setPhase("playing");
      persist(it.id);
    },
    [persist],
  );

  /** Next item: retake queue → finished items of the generation batch → bank. */
  const load = useCallback(
    async (lvl: CefrLevel, reuse = S.current.allowSeen) => {
      setPhase("loading");
      try {
        const q = S.current.queue;
        if (q) {
          const nextId = q.find((id) => !usedIds.current.includes(id));
          const it = nextId ? await fetchItemById(nextId) : null;
          if (it) return play(it);
          return setPhase("summary");
        }
        const batchReady = jobs.batch(S.current.batchId).filter((j) => j.status === "done" && j.itemId && !usedIds.current.includes(j.itemId));
        if (batchReady[0]?.itemId) {
          const it = await fetchItemById(batchReady[0].itemId);
          if (it) return play(it);
        }
        // Writing: resume a prompt with an unfinished draft on this device first.
        const prefer = spec.section === "writing" && taskType !== "build_a_sentence" ? await draftItemIds() : [];
        const focusArg = focusSpec(S.current.focus) ? S.current.focus : null;
        let r: Awaited<ReturnType<typeof fetchNextItem>>;
        if (S.current.auto && !focusArg) {
          const t = autoTarget(skillsRef.current.get(taskType));
          const order = [...CEFR_LEVELS].sort((a, b) => Math.abs(LEVEL_BASE[a] - t.difficulty) - Math.abs(LEVEL_BASE[b] - t.difficulty));
          r = await fetchNextItem(taskType, order[0], usedIds.current, prefer, null, reuse, t.difficulty);
          for (const l of order.slice(1)) {
            if (r.item) break;
            const alt = await fetchNextItem(taskType, l, usedIds.current, prefer, null, reuse, t.difficulty);
            if (alt.item) r = alt;
          }
        } else r = await fetchNextItem(taskType, lvl, usedIds.current, prefer, focusArg, reuse);
        setUnseenLeft(r.unseenLeft);
        setUsedAvailable(r.usedAvailable);
        if (r.item) return play(r.item);
        const pending = jobs.batch(S.current.batchId).some((j) => j.status === "queued" || j.status === "running");
        setPhase(pending ? "waiting" : "empty");
      } catch (e) {
        setMessage(String((e as Error).message));
        setPhase("error");
      }
    },
    [taskType, spec.section, jobs, play],
  );

  // While waiting for generated exercises, continue as soon as one is ready.
  useEffect(() => {
    if (phase !== "waiting") return;
    const ready = batch.find((j) => j.status === "done" && j.itemId && !usedIds.current.includes(j.itemId));
    if (ready) {
      load(level);
      return;
    }
    if (batch.length && batch.every((j) => j.status === "failed")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reflect background job failure
      setMessage(batch[0]?.message ?? "Generation failed.");
      setPhase("empty");
    } else if (batch.length && batch.every((j) => j.status === "failed" || j.status === "done")) setPhase("empty");
  }, [phase, batch, load, level]);

  const begin = async (opts: { first?: BankItem; lvl?: CefrLevel; n?: number; q?: string[] | null; meta?: Record<string, unknown> } = {}) => {
    levelTouched.current = true; // the Auto preselect must not change a session that has started
    setPhase("loading");
    try {
      const lvl = opts.lvl ?? level;
      const id = await startAttemptWithMeta(spec.section, {
        task_type: taskType,
        level: lvl,
        ...(fspec ? { focus } : {}),
        ...(S.current.auto && !fspec ? { auto: true } : {}),
        ...(opts.meta ?? {}),
      });
      S.current = { ...S.current, attemptId: id, level: lvl, count: opts.n ?? count, index: 0, results: [], queue: opts.q ?? null };
      setAttemptId(id);
      setIndex(0);
      setResults([]);
      setQueue(opts.q ?? null);
      usedIds.current = [];
      if (opts.first) play(opts.first);
      else await load(lvl);
    } catch (e) {
      setMessage(String((e as Error).message));
      setPhase("error");
    }
  };

  const resume = async (p: PausedAttempt) => {
    levelTouched.current = true; // a running session keeps its own level setting
    const g = p.progress;
    usedIds.current = g.used_ids ?? [];
    S.current = {
      ...S.current,
      attemptId: p.id,
      level: g.level,
      count: g.count,
      index: g.index,
      results: g.results ?? [],
      allowSeen: !!g.allow_seen,
      queue: g.queue ?? null,
      batchId: g.batch ?? null,
      focus: g.focus ?? null,
      auto: !!g.auto,
    };
    setAuto(!!g.auto); // the session's own setting, not the Auto preselect of the setup screen
    setAttemptId(p.id);
    setLevel(g.level);
    setCount(g.count);
    setIndex(g.index);
    setResults(g.results ?? []);
    setAllowSeen(!!g.allow_seen);
    setQueue(g.queue ?? null);
    setBatchId(g.batch ?? null);
    setFocus(g.focus ?? null);
    setPaused(null);
    const it = g.current_item_id ? await fetchItemById(g.current_item_id) : null;
    if (it) play(it);
    else await load(g.level);
  };

  // Entry points: ?item= (generated on demand), ?retake=, ?resume=, or offer to continue a paused session.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      if (startItemId) {
        const it = await fetchItemById(startItemId);
        if (!it) return;
        const n = Number(params.get("n")) || 1;
        setLevel(it.cefr_level);
        setCount(n);
        await begin({ first: it, lvl: it.cefr_level, n });
        return;
      }
      if (retakeId) {
        const ids = await attemptItemIds(retakeId);
        const { data } = await supabaseBrowser().from("attempts").select("meta").eq("id", retakeId).single();
        const lvl = ((data?.meta as { level?: CefrLevel })?.level ?? "C1") as CefrLevel;
        if (!ids.length) return setMessage("That session has no answered items to retake.");
        setLevel(lvl);
        setCount(ids.length);
        setRetakeOf(retakeId);
        await begin({ lvl, n: ids.length, q: ids, meta: { retake_of: retakeId } });
        return;
      }
      const candidates = resumeId
        ? (await listPaused(undefined, 20)).filter((p) => p.id === resumeId)
        : await listPaused(taskType, 1);
      if (candidates[0]) {
        setPaused(candidates[0]);
        if (resumeId) await resume(candidates[0]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  /** Generate the exercises still needed for this session (2 at a time, in the background). */
  const generateMore = () => {
    const remaining = Math.max(1, count - index);
    const id = jobs.enqueue({ taskType, level, focus: fspec ? focus : null }, remaining);
    setBatchId(id);
    S.current.batchId = id;
    setMessage(null);
    setPhase("waiting");
    persist(null, { batchId: id });
  };

  const reuseUsed = async () => {
    setAllowSeen(true);
    S.current.allowSeen = true;
    await load(level, true);
  };

  const summaryMeta = (rs: Result[]) => {
    const bands = rs.map((r) => r.band).filter((b): b is number => b !== undefined);
    return {
      task_type: taskType,
      level,
      ...(fspec ? { focus } : {}),
      ...(retakeOf ? { retake_of: retakeOf } : {}),
      items: rs.length,
      correct: rs.reduce((s, r) => s + r.correct, 0),
      total: rs.reduce((s, r) => s + r.total, 0),
      ...(bands.length ? { band: bands.reduce((a, b) => a + b, 0) / bands.length } : {}),
    };
  };

  const onSubmit = async (r: PlayerResult) => {
    if (!attemptId || !item) return;
    const band = typeof r.scores?.band === "number" ? (r.scores.band as number) : undefined;
    const next = [...results, { correct: r.score.correct, total: r.score.total, band }];
    setResults(next);
    S.current.results = next;
    let sessionId = attemptId;
    try {
      const response = {
        item,
        userAnswer: r.userAnswer,
        isCorrect: r.score.total ? r.score.correct === r.score.total : null,
        timeMs: msSince(itemStart.current),
        scores: r.scores ?? { correct: r.score.correct, total: r.score.total, marks: r.score.marks },
        feedback: r.feedback,
        errors: r.score.errors,
      };
      try {
        await saveResponse({ attemptId: sessionId, ...response });
      } catch (e) {
        if (!isMissingAttempt(e)) throw e;
        // the session was deleted meanwhile (History, or Discard on another screen): keep the answer in a new one
        sessionId = await startAttemptWithMeta(spec.section, { ...summaryMeta(next), recovered: true });
        S.current = { ...S.current, attemptId: sessionId };
        setAttemptId(sessionId);
        await saveResponse({ attemptId: sessionId, ...response });
        setMessage("This session had been deleted, so your answer was saved in a new session.");
      }
      // skill estimate + item difficulty (Elo), in the background
      void recordOutcome(item, r.scores ?? { correct: r.score.correct, total: r.score.total })
        .then(loadSkills)
        .then((sk) => {
          skillsRef.current = sk;
          setSkills(sk);
        })
        .catch(() => {});
      // running result on the attempt (History) + resume point = the NEXT item
      await updateAttemptMeta(sessionId, summaryMeta(next));
      await persist(null, { results: next, index: index + 1 });
    } catch (e) {
      setMessage(`Your answer couldn't be saved (${(e as Error).message}). Check your connection and submit again.`);
    }
  };

  const onNext = async () => {
    if (index + 1 >= count) {
      if (attemptId) await finishAttempt(attemptId, summaryMeta(results));
      setPhase("summary");
      return;
    }
    setIndex((i) => i + 1);
    S.current.index = index + 1;
    await load(level);
  };

  // ---------------------------------------------------------------- setup
  if (phase === "setup")
    return (
      <div className="max-w-xl space-y-4">
        {paused && (
          <Card className="border-accent">
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">Paused session</p>
            <p className="mt-1 font-medium">
              Item {Math.min(paused.progress.index + 1, paused.progress.count)} of {paused.progress.count} · {paused.progress.level}
              {focusSpec(paused.progress.focus) ? ` · ${focusSpec(paused.progress.focus)!.label}` : ""}
            </p>
            <p className="mb-4 text-xs text-muted">Started {new Date(paused.started_at).toLocaleString()}</p>
            <div className="flex flex-wrap gap-3">
              <button className={buttonClass.primary} onClick={() => resume(paused)}>
                Continue where I left off
              </button>
              <button
                className={buttonClass.ghost}
                onClick={async () => {
                  await abandonAttempt(paused.id);
                  setPaused(null);
                }}
              >
                Discard it
              </button>
            </div>
          </Card>
        )}
        <Card>
          {fspec ? (
            <div className="mb-4 rounded-xl border border-accent bg-accent-soft px-3 py-2.5 text-sm">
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
            <div role="radiogroup" className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5">
              {!fspec && (
                <button
                  role="radio"
                  aria-checked={auto}
                  onClick={() => {
                    levelTouched.current = true;
                    setAuto(true);
                  }}
                  className={`rounded-lg px-4 py-1.5 text-sm ${auto ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}
                >
                  Auto
                </button>
              )}
              {CEFR_LEVELS.map((l) => (
                <button
                  key={l}
                  role="radio"
                  aria-checked={!auto && level === l}
                  onClick={() => {
                    levelTouched.current = true;
                    setAuto(false);
                    setLevel(l);
                  }}
                  className={`rounded-lg px-4 py-1.5 text-sm ${!auto && level === l ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}
                >
                  {l}
                </button>
              ))}
            </div>
            <SkillLine skill={skills.get(taskType)} auto={auto && !fspec} />
            {!fspec && (
              <div className="mt-2">
                <RulesNote title="How Auto works" rules={AUTO_RULES} />
              </div>
            )}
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
          <button className={buttonClass.primary} onClick={() => begin()}>
            {paused ? "Start a new session" : "Start"}
          </button>
        </Card>
      </div>
    );

  // ---------------------------------------------------------------- summary
  if (phase === "summary") {
    const correct = results.reduce((s, r) => s + r.correct, 0);
    const total = results.reduce((s, r) => s + r.total, 0);
    const bands = results.map((r) => r.band).filter((b): b is number => b !== undefined);
    return (
      <Card className="max-w-xl">
        <p className="mb-1 text-sm text-muted">
          Session complete · {level}
          {retakeOf ? " · retake" : ""}
        </p>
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

  // ---------------------------------------------------------------- playing
  const pending = batch.filter((j) => j.status === "queued" || j.status === "running").length;
  const side = (
    <div className="shadow-card space-y-3 rounded-2xl border border-border bg-surface p-4 text-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">Session</span>
        <button className="text-xs text-muted hover:text-fg" onClick={() => setPanelHidden(true)} aria-label="Hide session panel">
          Hide ✕
        </button>
      </div>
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
      {queue ? (
        <div className="flex justify-between">
          <span className="text-muted">Mode</span>
          <span>Retake</span>
        </div>
      ) : (
        unseenLeft !== null && (
          <div className="flex justify-between">
            <span className="text-muted">New items left</span>
            <span className="tabular">{unseenLeft}</span>
          </div>
        )
      )}
      {pending > 0 && (
        <div className="flex justify-between">
          <span className="text-muted">Being generated</span>
          <span className="tabular">{pending}</span>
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
      <button className={`${buttonClass.secondary} w-full justify-center text-xs`} onClick={() => setEnding(true)}>
        End session…
      </button>
      <p className="border-t border-border pt-3 text-xs text-muted">
        Leaving this page pauses the session — continue later from Practice or History.
      </p>
      <p className={`hidden text-xs text-muted ${spec.section === "speaking" ? "" : "lg:block"}`}>
        Shortcuts: <kbd>1–4</kbd> choose · <kbd>Enter</kbd> check / next
        {spec.section === "listening" && <> · <kbd>Space</kbd> play{replay ? " / pause" : ""}</>}
      </p>
    </div>
  );

  const mobileBar = (
    <div className="mb-4 flex items-center gap-3 text-xs text-muted lg:hidden">
      <span className="tabular">
        {Math.min(index + 1, count)}/{count}
      </span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-accent" style={{ width: `${(index / count) * 100}%` }} />
      </div>
      <span>{level}</span>
      <button className="rounded-lg border border-border px-2 py-1 text-xs text-muted" onClick={() => setEnding(true)}>
        End
      </button>
      {results.some((r) => r.total) && (
        <span className="tabular">
          {results.reduce((s, r) => s + r.correct, 0)}/{results.reduce((s, r) => s + r.total, 0)} correct
        </span>
      )}
    </div>
  );

  return (
    <SplitLayout side={panelHidden ? null : <div className="hidden lg:block">{side}</div>}>
      {ending && (
        <EndSessionDialog
          answered={results.length}
          onCancel={() => setEnding(false)}
          onDraft={async () => {
            if (item) await persist(item.id);
            setEnding(false); // Next keeps page state on back-navigation: don't come back to an open dialog
            router.push("/practice");
          }}
          onDiscard={async () => {
            if (attemptId) await deleteAttempt(attemptId);
            // Next keeps this page's state for back-navigation: never come back to the deleted session
            S.current = { ...S.current, attemptId: null };
            setAttemptId(null);
            setPhase("setup");
            setEnding(false);
            router.push("/practice");
          }}
        />
      )}
      {mobileBar}
      {panelHidden && (
        <div className="mb-3 hidden justify-end gap-4 lg:flex">
          <button className="text-xs text-muted hover:text-fg" onClick={() => setEnding(true)}>
            End session…
          </button>
          <button className="text-xs text-muted hover:text-fg" onClick={() => setPanelHidden(false)}>
            Show session panel
          </button>
        </div>
      )}
      {message && <p className="mb-4 text-sm text-warn">{message}</p>}
      {phase === "loading" && <div className="h-40 animate-pulse rounded-2xl bg-surface-2" />}
      {phase === "error" && <p className="text-sm text-bad">Something went wrong: {message}</p>}
      {phase === "waiting" && (
        <Card className="max-w-lg">
          <p className="mb-1 font-medium">
            Generating your next exercise{pending > 1 ? `s (${pending} in progress or queued)` : ""}…
          </p>
          <p className="mb-4 text-xs text-muted">
            You can leave this page — the session is paused and generation continues in the background.
          </p>
          <GenerateProgress audio={spec.section === "listening" || spec.section === "speaking"} />
        </Card>
      )}
      {phase === "empty" && (
        <Card className="max-w-lg">
          <p className="mb-1 text-lg font-semibold">
            {fspec ? `You've done every ${level} item for “${fspec.label}”` : `You've done every ${level} exercise of this type`}
          </p>
          <p className="mb-5 text-sm text-muted">
            Should I generate {Math.max(1, count - index) > 1 ? `the ${Math.max(1, count - index)} remaining exercises` : "a new one"}? They are
            created 2 at a time (about 15–90 seconds each) and checked by a second AI before you see them. You start as soon as the
            first is ready.
            {usedAvailable > 0 && ` Or practise ones you've already done (${usedAvailable} available).`}
          </p>
          <div className="flex flex-wrap gap-3">
            <button className={buttonClass.primary} onClick={generateMore}>
              {Math.max(1, count - index) > 1
                ? `Yes, generate ${Math.max(1, count - index)} ${fspec ? fspec.label.toLowerCase() + " " : ""}exercises`
                : fspec
                  ? `Yes, generate a ${fspec.label.toLowerCase()} exercise`
                  : "Yes, generate a new one"}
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
        <div data-lookup={item.task_type}>
          <TaskGuide taskType={item.task_type} />
          <Player key={item.id} item={item} onSubmit={onSubmit} onNext={onNext} isLast={index + 1 >= count} />
        </div>
      )}
    </SplitLayout>
  );
}

/** "End session": keep it as a draft (resume later) or throw it away. */
function EndSessionDialog({
  answered,
  onCancel,
  onDraft,
  onDiscard,
}: {
  answered: number;
  onCancel: () => void;
  onDraft: () => Promise<void>;
  onDiscard: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const run = (f: () => Promise<void>) => async () => {
    setBusy(true);
    await f();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-title"
        onClick={(e) => e.stopPropagation()}
        className="pb-safe w-full max-w-md rounded-t-3xl border border-border bg-surface p-6 shadow-2xl sm:rounded-3xl"
      >
        <h2 id="end-title" className="mb-1 text-xl font-semibold tracking-tight">
          End this session?
        </h2>
        <p className="mb-5 text-sm text-muted">
          {answered ? `You've answered ${answered} exercise${answered === 1 ? "" : "s"} so far.` : "You haven't answered anything yet."}
        </p>
        <div className="grid gap-2">
          <button className={buttonClass.primary} disabled={busy} onClick={run(onDraft)}>
            Save as draft
            <span className="text-xs font-normal opacity-80">— continue later from Practice or History</span>
          </button>
          <button
            className="rounded-xl border border-bad/40 px-4 py-2.5 text-sm font-medium text-bad hover:bg-bad/10 disabled:opacity-50"
            disabled={busy}
            onClick={run(onDiscard)}
          >
            Discard{answered ? " — delete its answers and the mistakes it logged" : ""}
          </button>
          <button className={buttonClass.ghost} disabled={busy} onClick={onCancel}>
            Keep practising
          </button>
        </div>
      </div>
    </div>
  );
}

/** "Your level" line under the level picker. */
function SkillLine({ skill, auto }: { skill: AbilityState | undefined; auto: boolean }) {
  if (!skill || skill.n === 0)
    return <p className="mt-1.5 text-xs text-muted">{auto ? "Auto starts near B2/C1 and adapts after every answer." : "Your level estimate appears after a few answers."}</p>;
  const v = viewOf(skill);
  const t = autoTarget(skill);
  return (
    <p className="mt-1.5 text-xs text-muted">
      Your level here ≈ <b className="text-fg">{v.level}</b>
      {v.calibrating ? ` (still calibrating · ${skill.n} answers)` : ` · ${skill.n} answers`}
      {auto ? ` · Auto serves ${t.level} items you should get right about 70 % of the time` : ""}
    </p>
  );
}
