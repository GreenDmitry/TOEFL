"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CEFR_LEVELS, SECTION_ORDER, SECTION_SPECS, TASK_SPECS, type CefrLevel, type Section, type TaskType } from "@config/exam";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { estimateGeneration, planAssembly, requiredSlots, type AssemblyPlan, type AssemblyStrategy, type ExamRequest } from "@/lib/exam/assemble";
import { loadInventory, saveExam, startExamAttempt, getExam } from "@/lib/exam/client";
import { ADAPTIVE_RULES, DIAGNOSTIC_BLOCKS, DIAGNOSTIC_RULES, DIAGNOSTIC_TIME_SCALE, MANUAL_RULES } from "@/lib/exam/rules";
import { useJobs } from "../jobs/jobs-provider";
import { RulesNote } from "../rules-note";
import { Card, CardTitle, buttonClass, inputClass } from "../ui";

type Scope = "full" | "section" | "task_type" | "diagnostic";
export interface ExamPreset {
  request: ExamRequest;
  timed: boolean;
  title: string;
  extra: Record<string, unknown>;
  nonce: number;
}
/** a different item mix each time an exam is assembled */
const randomSeed = () => Math.floor(Math.random() * 1e6);

/** Measured average cost per accepted item (docs/generation-cost.md + Phase 4 runs). */
const COST: Partial<Record<TaskType, number>> = {
  complete_the_words: 0.023,
  read_daily_life: 0.03,
  read_academic_passage: 0.06,
  listen_choose_response: 0.02,
  listen_conversation: 0.05,
  listen_announcement: 0.05,
  listen_academic_talk: 0.14,
  build_a_sentence: 0.01,
  write_email: 0.01,
  write_academic_discussion: 0.015,
  listen_and_repeat: 0.025,
  take_an_interview: 0.025,
};

const today = () => new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" });
const titleFor = (scope: Scope, section: Section, task: TaskType, mode: "adaptive" | CefrLevel) =>
  scope === "diagnostic"
    ? `Diagnostic · ${today()}`
    : `${scope === "full" ? "Full test" : scope === "section" ? SECTION_SPECS[section].label : TASK_SPECS[task].label} · ${mode === "adaptive" ? "Adaptive" : mode} · ${today()}`;

/** Exam Generator (plan §5.6): scope, Adaptive or Manual level, timing; checks the bank and asks how to fill gaps. */
/** A running "generate the missing tasks" batch, kept across pages and reloads. */
interface PendingGen {
  batches: string[];
  request: ExamRequest;
  title: string;
  extra: Record<string, unknown>;
  timed: boolean;
  strategy: AssemblyStrategy;
  /** unseen tasks in the bank before generating */
  untouchedBefore: number;
}
const PENDING_KEY = "exam-gen-pending";

export function ExamGenerator({ onCreated, preset }: { onCreated: () => void; preset?: ExamPreset | null }) {
  const router = useRouter();
  const jobs = useJobs();
  const [scope, setScope] = useState<Scope>("full");
  const [section, setSection] = useState<Section>("reading");
  const [task, setTask] = useState<TaskType>("read_academic_passage");
  const [sets, setSets] = useState(2);
  const [mode, setMode] = useState<"adaptive" | "manual">("adaptive");
  const [level, setLevel] = useState<CefrLevel>("C1");
  const [timed, setTimed] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ request: ExamRequest; plan: AssemblyPlan; withSeen: AssemblyPlan; title: string; extra: Record<string, unknown>; timed: boolean } | null>(null);
  const [genUpTo, setGenUpTo] = useState(0);
  const [pending, setPendingState] = useState<PendingGen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const setPending = (p: PendingGen | null) => {
    setPendingState(p);
    try {
      if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
      else localStorage.removeItem(PENDING_KEY);
    } catch {}
  };
  // a generation started earlier (other page, reload) is picked up again
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null") as PendingGen | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore once from storage
      if (saved?.batches?.length) setPendingState(saved);
    } catch {}
  }, []);

  const difficulty = mode === "adaptive" ? "adaptive" : level;
  const request = useMemo<ExamRequest>(
    () =>
      scope === "diagnostic"
        ? { scope: "custom", taskTypes: DIAGNOSTIC_BLOCKS, difficulty: "adaptive" }
        : scope === "full"
        ? { scope, difficulty }
        : scope === "section"
          ? { scope, sections: [section], difficulty }
          : { scope, taskTypes: [{ taskType: task, sets }], difficulty },
    [scope, section, task, sets, difficulty],
  );
  const adaptiveHasEffect = scope === "full" || (scope === "section" && SECTION_SPECS[section].adaptive);

  /** Builds a plan from the bank: untouched only, and with seen items as the fallback. */
  const check = async (
    req: ExamRequest = request,
    title: string = titleFor(scope, section, task, difficulty),
    extra: Record<string, unknown> = scope === "diagnostic" ? { diagnostic: true, time_scale: DIAGNOSTIC_TIME_SCALE } : {},
    isTimed: boolean = timed,
  ) => {
    setError(null);
    setNotice(null);
    setBusy("Checking the item bank…");
    try {
      const slots = requiredSlots(req);
      const inv = await loadInventory(slots);
      const seed = randomSeed();
      const p = planAssembly(slots, inv, { strategy: "untouched_only", seed });
      const withSeen = planAssembly(slots, inv, { strategy: "mix_used", seed });
      const meta = { title, extra, timed: isTimed };
      if (p.complete) return create(req, p, "untouched_only", meta);
      setPlan({ request: req, plan: p, withSeen, ...meta });
      setGenUpTo(p.summary.unfilled);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = async (req: ExamRequest, p: AssemblyPlan, strategy: string, meta: { title: string; extra: Record<string, unknown>; timed: boolean }) => {
    setBusy("Saving the exam…");
    const id = await saveExam({ title: meta.title, request: req, plan: p, timed: meta.timed, strategy, extra: meta.extra });
    setPlan(null);
    setBusy(null);
    onCreated();
    return id;
  };

  const startNow = async (examId: string) => {
    const exam = await getExam(examId);
    if (!exam) return;
    const attemptId = await startExamAttempt(exam);
    router.push(`/exams/run?id=${attemptId}`);
  };

  // generation for the missing items: one background batch per (task type, level)
  const generate = (upTo: number, strategy: AssemblyStrategy) => {
    if (!plan) return;
    setNotice(null);
    setError(null);
    let left = upTo;
    const ids: string[] = [];
    for (const s of plan.plan.shortages) {
      if (left <= 0) break;
      const n = Math.min(left, s.missing);
      if (n > 0) ids.push(jobs.enqueue({ taskType: s.taskType, level: s.level }, n));
      left -= n;
    }
    setPending({ batches: ids, request: plan.request, title: plan.title, extra: plan.extra, timed: plan.timed, strategy, untouchedBefore: plan.plan.summary.untouched });
    setPlan(null);
  };
  const batchJobs = (pending?.batches ?? []).flatMap((b) => jobs.batch(b));
  const genDone = batchJobs.filter((j) => j.status === "done" || j.status === "failed").length;
  const genFinished = !!pending && jobs.ready && genDone === batchJobs.length;
  useEffect(() => {
    if (!genFinished || !pending) return;
    const job = pending;
    // a failure that is not a quality rejection (spend limit, budget, network) explains itself
    const hardFail = batchJobs.find((j) => j.status === "failed" && j.message && !/quality check/i.test(j.message))?.message;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- background generation finished
    setPending(null);
    // re-count the bank: everything generated so far is saved and used from now on
    void (async () => {
      try {
        const slots = requiredSlots(job.request);
        const inv = await loadInventory(slots);
        const seed = randomSeed();
        const p = planAssembly(slots, inv, { strategy: job.strategy === "generate_missing" ? "untouched_only" : "mix_used", seed });
        const meta = { title: job.title, extra: job.extra, timed: job.timed };
        if (p.complete) {
          const id = await create(job.request, p, job.strategy, meta);
          await startNow(id);
          return;
        }
        // partly done: show what is STILL missing (not the original gap)
        const untouched = planAssembly(slots, inv, { strategy: "untouched_only", seed });
        const withSeen = planAssembly(slots, inv, { strategy: "mix_used", seed });
        setPlan({ request: job.request, plan: untouched, withSeen, ...meta });
        setGenUpTo(untouched.summary.unfilled);
        // counted from the bank, so tasks finished on the server after a reload count too
        const made = Math.max(0, untouched.summary.untouched - (job.untouchedBefore ?? 0));
        setNotice(
          `${made} new task${made === 1 ? " was" : "s were"} added to the bank and will be used. ` +
            `${untouched.summary.unfilled} still missing (${hardFail ? "generation stopped" : "some didn't pass the quality check"}) — generate just those, or fill them with exercises you've seen.`,
        );
        if (hardFail) setError(hardFail);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genFinished]);

  useEffect(() => {
    if (!preset) return;
    // a "Fresh copy" request from the library
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs the bank check for the preset
    void check(preset.request, preset.title, preset.extra, preset.timed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.nonce]);
  const shortage = plan?.plan.summary;
  const seenCanFill = plan ? plan.withSeen.complete : false;
  const est = (n: number) => {
    if (!plan) return { usd: 0, minutes: 0 };
    let left = n;
    const by: Partial<Record<TaskType, number>> = {};
    for (const s of plan.plan.shortages) {
      const k = Math.min(left, s.missing);
      if (k > 0) by[s.taskType] = (by[s.taskType] ?? 0) + k;
      left -= k;
    }
    return estimateGeneration({ toGenerate: n, generateByTaskType: by }, { perItemUsd: COST, perItemSec: 60, concurrency: 2 });
  };

  return (
    <Card>
      <CardTitle>New exam</CardTitle>
      <div className="grid gap-4">
        <div className="grid gap-1.5 text-sm">
          What to test
          <div role="radiogroup" aria-label="Scope" className="grid grid-cols-4 rounded-xl border border-border bg-surface-2 p-1">
            {(["full", "section", "task_type", "diagnostic"] as const).map((s) => (
              <button key={s} role="radio" aria-checked={scope === s} onClick={() => setScope(s)} className={`rounded-lg py-2 text-sm ${scope === s ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}>
                {s === "full" ? "Full test" : s === "section" ? "Section" : s === "task_type" ? "Task type" : "Diagnostic"}
              </button>
            ))}
          </div>
        </div>
        {scope === "section" && (
          <select className={inputClass} value={section} onChange={(e) => setSection(e.target.value as Section)} aria-label="Section">
            {SECTION_ORDER.map((s) => (
              <option key={s} value={s}>
                {SECTION_SPECS[s].label} · {SECTION_SPECS[s].timeLimitSec / 60} min
              </option>
            ))}
          </select>
        )}
        {scope === "task_type" && (
          <div className="flex gap-2">
            <select className={`${inputClass} flex-1`} value={task} onChange={(e) => setTask(e.target.value as TaskType)} aria-label="Task type">
              {PHASE2_TASK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TASK_SPECS[t].label}
                </option>
              ))}
            </select>
            <select className={`${inputClass} w-24`} value={sets} onChange={(e) => setSets(Number(e.target.value))} aria-label="How many">
              {[1, 2, 3, 4, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  ×{n}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === "diagnostic" && <RulesNote title="What the diagnostic does" rules={DIAGNOSTIC_RULES} open />}
        <div className={`grid gap-2 text-sm ${scope === "diagnostic" ? "hidden" : ""}`}>
          Difficulty
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              role="radio"
              aria-checked={mode === "adaptive"}
              onClick={() => setMode("adaptive")}
              className={`rounded-xl border px-3.5 py-3 text-left ${mode === "adaptive" ? "border-accent bg-accent-soft" : "border-border"}`}
            >
              <span className="block font-semibold">Adaptive</span>
              <span className="text-xs text-muted">Like the real test: module 2 gets harder or easier from your module 1 result</span>
            </button>
            <button
              role="radio"
              aria-checked={mode === "manual"}
              onClick={() => setMode("manual")}
              className={`rounded-xl border px-3.5 py-3 text-left ${mode === "manual" ? "border-accent bg-accent-soft" : "border-border"}`}
            >
              <span className="block font-semibold">Manual level</span>
              <span className="text-xs text-muted">Every task at the level you pick</span>
            </button>
          </div>
          {mode === "manual" && (
            <div role="radiogroup" aria-label="Level" className="grid grid-cols-3 rounded-xl border border-border bg-surface-2 p-1">
              {CEFR_LEVELS.map((l) => (
                <button key={l} role="radio" aria-checked={level === l} onClick={() => setLevel(l)} className={`rounded-lg py-2 text-sm ${level === l ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
          )}
          {mode === "adaptive" && !adaptiveHasEffect && (
            <p className="text-xs text-muted">Only Reading and Listening adapt; this exam uses C1 tasks throughout.</p>
          )}
          <RulesNote key={mode} title={mode === "adaptive" ? "How the adaptive exam works" : "How a manual-level exam works"} rules={mode === "adaptive" ? ADAPTIVE_RULES : MANUAL_RULES} />
        </div>

        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
          Timed (section clocks like the real test)
        </label>

        {error && <p className="rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}

        {notice && <p className="rounded-lg bg-accent/10 px-3 py-2 text-sm">{notice}</p>}

        {pending ? (
          <div className="rounded-xl border border-border p-3 text-sm">
            <p className="mb-2 font-medium">
              Generating {batchJobs.length} task{batchJobs.length === 1 ? "" : "s"}… {genDone}/{batchJobs.length}
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${(genDone / Math.max(1, batchJobs.length)) * 100}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">You can leave this page — generation continues. The exam starts when it&apos;s ready.</p>
          </div>
        ) : !plan ? (
          <button className={buttonClass.primary} disabled={!!busy} onClick={() => check()}>
            {busy ?? "Create exam"}
          </button>
        ) : (
          <div className="space-y-3 rounded-xl border border-warn/40 bg-warn/5 p-3.5 text-sm" role="region" aria-label="Missing tasks">
            <p className="font-medium">
              The bank has {shortage!.untouched} of {shortage!.needed} tasks you haven&apos;t seen. {shortage!.unfilled} missing:
            </p>
            <ul className="space-y-0.5 text-xs text-muted">
              {plan.plan.shortages.map((s) => (
                <li key={s.bucket}>
                  {TASK_SPECS[s.taskType].label} {s.level}: {s.missing} missing ({s.untouchedAvailable} new available)
                </li>
              ))}
            </ul>
            <div className="grid gap-2">
              <button className={buttonClass.primary} onClick={() => generate(shortage!.unfilled, "generate_missing")}>
                Generate the {shortage!.unfilled} missing · ≈ ${est(shortage!.unfilled).usd.toFixed(2)} · ≈ {Math.ceil(est(shortage!.unfilled).minutes)} min
              </button>
              <button className={buttonClass.secondary} disabled={!seenCanFill} onClick={() => create(plan.request, plan.withSeen, "mix_used", plan).then(startNow)}>
                {seenCanFill ? "Use exercises I've seen (free, instant)" : "Not enough seen exercises to fill the gaps"}
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button className={buttonClass.secondary} disabled={genUpTo < 1} onClick={() => generate(genUpTo, "generate_then_mix")}>
                  Generate up to
                </button>
                <input
                  type="number"
                  min={1}
                  max={shortage!.unfilled}
                  value={genUpTo}
                  onChange={(e) => setGenUpTo(Math.max(0, Math.min(shortage!.unfilled, Number(e.target.value) || 0)))}
                  className={`${inputClass} w-20`}
                  aria-label="How many to generate"
                />
                <span className="text-xs text-muted">≈ ${est(genUpTo).usd.toFixed(2)}, the rest from seen exercises</span>
              </div>
              <button className={buttonClass.ghost} onClick={() => { setPlan(null); setNotice(null); }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
