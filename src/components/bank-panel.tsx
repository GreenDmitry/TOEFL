"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CEFR_LEVELS, type CefrLevel, type TaskType } from "@config/exam";
import { Card, CardTitle, buttonClass } from "./ui";

interface Row {
  taskType: TaskType;
  label: string;
  section: string;
  levels: Record<CefrLevel, { validated: number; rejected: number }>;
}
interface Status {
  target: number;
  rows: Row[];
  configured: boolean;
}
interface Result {
  status: "validated" | "rejected" | "duplicate" | "format_failed";
  taskType: TaskType;
  targetLevel: CefrLevel;
  level?: CefrLevel;
  topic: string;
  costUsd: number;
  ms: number;
  issues: string[];
}

const CONCURRENCY = 4;
const FILL_KEY = "bank-fill-settings";
const MAX_TARGET = 100;
const ATTEMPTS_PER_MISSING = 3;

/**
 * Settings → Item bank: stock per task type × level and a "Fill" loop that
 * calls /api/admin/generate-batch one item at a time (plan §4.1). Every item
 * is saved as it completes, so stopping or closing the tab loses nothing.
 */
export function BankPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [log, setLog] = useState<Result[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [spent, setSpent] = useState(0);
  // Which levels to fill and how many validated items per level (remembered on this device).
  const [levels, setLevels] = useState<CefrLevel[]>([...CEFR_LEVELS]);
  const [target, setTarget] = useState<number>(20);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FILL_KEY) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore persisted fill settings
      if (Array.isArray(saved?.levels)) setLevels(saved.levels.filter((l: string) => (CEFR_LEVELS as readonly string[]).includes(l)));
      if (Number.isInteger(saved?.target)) setTarget(Math.max(1, Math.min(MAX_TARGET, saved.target)));
    } catch {}
  }, []);
  const saveFill = (lv: CefrLevel[], t: number) => {
    setLevels(lv);
    setTarget(t);
    localStorage.setItem(FILL_KEY, JSON.stringify({ levels: lv, target: t }));
  };
  const stop = useRef(false);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/admin/bank-status");
    if (r.ok) setStatus(await r.json());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    refresh();
  }, [refresh]);

  async function fill(only?: TaskType) {
    if (!status) return;
    stop.current = false;
    setMessage(null);
    setRunning(only ?? "all");
    let wake: { release: () => Promise<void> } | null = null;
    try {
      wake =
        (await (
          navigator as Navigator & {
            wakeLock?: {
              request: (
                t: "screen",
              ) => Promise<{ release: () => Promise<void> }>;
            };
          }
        ).wakeLock?.request("screen")) ?? null;
    } catch {
      wake = null;
    }

    // Buckets (task × level) still below target, each with an attempts budget.
    const have = new Map<string, number>();
    const inFlight = new Map<string, number>();
    const attemptsLeft = new Map<string, number>();
    const buckets: { taskType: TaskType; level: CefrLevel; key: string }[] = [];
    for (const row of status.rows) {
      if (only && row.taskType !== only) continue;
      for (const l of levels) {
        const key = `${row.taskType}/${l}`;
        const v = row.levels[l].validated;
        have.set(key, v);
        if (v < target) {
          buckets.push({ taskType: row.taskType, level: l, key });
          attemptsLeft.set(key, (target - v) * ATTEMPTS_PER_MISSING);
        }
      }
    }
    /**
     * Next job: the bucket furthest from its target (counting requests already
     * running), so every task type progresses together and no bucket is
     * overfilled by parallel requests.
     */
    const nextJob = () => {
      const open = buckets.filter(
        (b) =>
          (attemptsLeft.get(b.key) ?? 0) > 0 &&
          (have.get(b.key) ?? 0) + (inFlight.get(b.key) ?? 0) < target,
      );
      if (!open.length) return null;
      open.sort(
        (a, b) =>
          (have.get(a.key) ?? 0) +
          (inFlight.get(a.key) ?? 0) -
          ((have.get(b.key) ?? 0) + (inFlight.get(b.key) ?? 0)),
      );
      const b = open[0];
      attemptsLeft.set(b.key, (attemptsLeft.get(b.key) ?? 0) - 1);
      inFlight.set(b.key, (inFlight.get(b.key) ?? 0) + 1);
      return b;
    };

    const worker = async () => {
      while (!stop.current) {
        const b = nextJob();
        if (!b) return;
        const job = { taskType: b.taskType, level: b.level, target };
        const done = () =>
          inFlight.set(b.key, Math.max(0, (inFlight.get(b.key) ?? 0) - 1));
        const res = await fetch("/api/admin/generate-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(job),
        }).catch(() => null);
        try {
          if (!res) {
            setMessage(
              "Network error — check your connection and press Fill again.",
            );
            stop.current = true;
            return;
          }
          const body = await res.json().catch(() => ({}));
          if (res.status === 429 && body.error === "budget_exceeded") {
            setMessage(
              `Monthly bank budget reached ($${Number(body.spentUsd).toFixed(2)} of $${Number(body.budgetUsd).toFixed(2)}). Raise the bank limit in Settings → Limits & AI to continue.`,
            );
            stop.current = true;
            return;
          }
          if (res.status === 429) {
            attemptsLeft.set(b.key, (attemptsLeft.get(b.key) ?? 0) + 1); // rate-limited: not a real attempt
            await new Promise((r) => setTimeout(r, 10_000));
            continue;
          }
          if (!res.ok) {
            setMessage(
              body.error === "openai_not_configured"
                ? "OpenAI is not configured: add OPENAI_API_KEY, OPENAI_MODEL_GENERATE and OPENAI_MODEL_SCORE in Vercel."
                : (body.message ?? `Generation failed (${res.status} ${body.error ?? ""}). Press Fill to retry.`),
            );
            stop.current = true;
            return;
          }
          if (body.status === "skipped") {
            // the server says this bucket is already full (e.g. filled from another tab)
            have.set(b.key, Math.max(have.get(b.key) ?? 0, target));
            continue;
          }
          const r = body as Result;
          setLog((l) => [r, ...l].slice(0, 30));
          setSpent((s) => s + r.costUsd);
          if (r.status === "validated" && r.level) {
            const k = `${r.taskType}/${r.level}`;
            have.set(k, (have.get(k) ?? 0) + 1);
            setStatus(
              (st) =>
                st && {
                  ...st,
                  rows: st.rows.map((row) =>
                    row.taskType !== r.taskType
                      ? row
                      : {
                          ...row,
                          levels: {
                            ...row.levels,
                            [r.level!]: {
                              ...row.levels[r.level!],
                              validated: row.levels[r.level!].validated + 1,
                            },
                          },
                        },
                  ),
                },
            );
          }
        } finally {
          // release the slot only after the result is counted (no momentary under-count)
          done();
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    await wake?.release().catch(() => {});
    setRunning(null);
    refresh();
  }

  const totalMissing =
    status?.rows.reduce(
      (s, r) =>
        s +
        CEFR_LEVELS.reduce(
          (a, l) => a + (levels.includes(l) ? Math.max(0, target - r.levels[l].validated) : 0),
          0,
        ),
      0,
    ) ?? 0;

  return (
    <Card className="lg:col-span-2">
      <CardTitle
        hint={
          status ? `target ${target} validated per selected level` : undefined
        }
      >
        Item bank
      </CardTitle>
      {!status ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <>
          {!status.configured && (
            <p className="mb-3 text-sm text-warn">
              OpenAI is not configured yet — generation is disabled.
            </p>
          )}
          <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-surface-2 px-4 py-3 text-sm">
            <span className="text-muted">Fill levels</span>
            <div className="flex gap-1.5" role="group" aria-label="Levels to fill">
              {CEFR_LEVELS.map((l) => {
                const on = levels.includes(l);
                return (
                  <button
                    key={l}
                    aria-pressed={on}
                    disabled={!!running}
                    onClick={() => {
                      const next = on ? levels.filter((x) => x !== l) : [...levels, l];
                      if (next.length) saveFill(CEFR_LEVELS.filter((x) => next.includes(x)), target);
                    }}
                    className={`rounded-lg border px-3 py-1 font-medium transition-colors ${
                      on ? "border-accent bg-accent text-accent-fg" : "border-border bg-surface text-muted"
                    }`}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-2">
              <span className="text-muted">Target per level</span>
              <input
                type="number"
                min={1}
                max={MAX_TARGET}
                value={target}
                disabled={!!running}
                onChange={(e) => saveFill(levels, Math.max(1, Math.min(MAX_TARGET, Number(e.target.value) || 1)))}
                className="w-20 rounded-lg border border-border bg-surface px-2 py-1 text-right tabular-nums"
                aria-label="Target per level"
              />
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1.5 pr-3 font-medium">Task type</th>
                  {CEFR_LEVELS.map((l) => (
                    <th key={l} className="px-2 py-1.5 text-right font-medium">
                      {l}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {status.rows.map((row) => (
                  <tr key={row.taskType}>
                    <td className="py-2 pr-3">
                      {row.label}
                      <span className="ml-2 text-xs text-muted capitalize">
                        {row.section}
                      </span>
                    </td>
                    {CEFR_LEVELS.map((l) => {
                      const v = row.levels[l].validated;
                      return (
                        <td
                          key={l}
                          className={`tabular px-2 py-2 text-right ${!levels.includes(l) ? "text-muted/50" : v >= target ? "text-good" : ""}`}
                        >
                          {v}
                        </td>
                      );
                    })}
                    <td className="py-2 pl-2 text-right">
                      <button
                        className={buttonClass.ghost}
                        disabled={!!running || !status.configured}
                        onClick={() => fill(row.taskType)}
                      >
                        Fill
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {running ? (
              <button
                className={buttonClass.secondary}
                onClick={() => (stop.current = true)}
              >
                Stop after current items
              </button>
            ) : (
              <button
                className={buttonClass.primary}
                disabled={!status.configured || totalMissing === 0}
                onClick={() => fill()}
              >
                {totalMissing === 0
                  ? "Bank is full"
                  : `Fill all (${totalMissing} missing)`}
              </button>
            )}
            <Link href="/bank" className={buttonClass.ghost}>
              Review items
            </Link>
            {(running || spent > 0) && (
              <span className="tabular text-sm text-muted">
                {running ? "Generating… " : ""}${spent.toFixed(2)} spent this
                session
              </span>
            )}
          </div>
          {running && (
            <p className="mt-2 text-xs text-muted">
              Keep this page open. Each item takes 10–100 s and is saved as soon
              as it is ready; you can stop at any time.
            </p>
          )}
          {message && <p className="mt-3 text-sm text-warn">{message}</p>}

          {log.length > 0 && (
            <ul className="mt-4 max-h-64 space-y-1 overflow-y-auto text-xs">
              {log.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span
                    className={`w-20 shrink-0 font-medium ${
                      r.status === "validated"
                        ? "text-good"
                        : r.status === "duplicate"
                          ? "text-muted"
                          : "text-warn"
                    }`}
                  >
                    {r.status === "format_failed" ? "format" : r.status}
                  </span>
                  <span className="w-44 shrink-0 truncate">
                    {r.taskType.replace(/_/g, " ")} → {r.level ?? r.targetLevel}
                  </span>
                  <span className="truncate text-muted">{r.topic}</span>
                  <span className="tabular ml-auto shrink-0 text-muted">
                    ${r.costUsd.toFixed(3)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
