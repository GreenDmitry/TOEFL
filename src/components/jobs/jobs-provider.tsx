"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CefrLevel, TaskType } from "@config/exam";
import { generateOnDemand } from "@/lib/practice/client";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * Background generation jobs (on-demand exercises). Lives in the app layout,
 * so jobs keep running while the user moves between pages; finished items are
 * announced with a toast and listed in the jobs tray.
 */
export interface GenJob {
  id: string;
  batchId: string;
  taskType: TaskType;
  level: CefrLevel;
  topic?: string;
  focus?: string | null;
  status: "queued" | "running" | "done" | "failed";
  itemId?: string;
  message?: string;
  startedAt: number;
  finishedAt?: number;
  costUsd?: number;
  /** automatic retries after a quality rejection */
  tries?: number;
}

interface JobsApi {
  jobs: GenJob[];
  /** queue N generations; returns the batch id */
  enqueue: (r: { taskType: TaskType; level: CefrLevel; topic?: string; focus?: string | null }, count?: number) => string;
  dismiss: (id: string) => void;
  clearFinished: () => void;
  batch: (batchId: string | null) => GenJob[];
  /** false until jobs saved before a reload are restored */
  ready: boolean;
}

const Ctx = createContext<JobsApi | null>(null);
const KEY = "gen-jobs";
const CONCURRENCY = 2;
/** A rejected exercise is retried once automatically, so a batch of N yields N. */
const MAX_RETRIES = 1;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function JobsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<GenJob[]>([]);
  const running = useRef(new Set<string>());
  const [ready, setReady] = useState(false);

  // restore + recover jobs interrupted by a full page reload
  useEffect(() => {
    let saved: GenJob[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore persisted jobs once
    setReady(true);
    if (!saved.length) return;
    const interrupted = saved.filter((j) => j.status === "running" || j.status === "queued");
    setJobs(saved.map((j) => (interrupted.includes(j) ? { ...j, status: "running" as const } : j)));
    // The server finishes a generation even if the page reloaded: look for items created since the job started.
    (async () => {
      const claimed = new Set(saved.map((j) => j.itemId).filter(Boolean));
      for (const j of interrupted) {
        const { data } = await supabaseBrowser()
          .from("items")
          .select("id, status, created_at")
          .eq("task_type", j.taskType)
          .eq("cefr_level", j.level)
          .gte("created_at", new Date(j.startedAt).toISOString())
          .order("created_at")
          .limit(10);
        const hit = (data ?? []).find((r) => r.status === "validated" && !claimed.has(r.id));
        if (hit) claimed.add(hit.id);
        const age = Date.now() - j.startedAt;
        setJobs((all) =>
          all.map((x) =>
            x.id !== j.id
              ? x
              : hit
                ? { ...x, status: "done", itemId: hit.id, finishedAt: Date.now() }
                : age > 6 * 60_000
                  ? { ...x, status: "failed", message: "Interrupted by a page reload", finishedAt: Date.now() }
                  : { ...x, status: "queued" }, // still fresh: run it again
          ),
        );
      }
    })();
  }, []);

  useEffect(() => {
    // only after the saved jobs are restored, or an early write would wipe them
    if (ready) localStorage.setItem(KEY, JSON.stringify(jobs.slice(-30)));
  }, [jobs, ready]);

  // scheduler: keep up to CONCURRENCY jobs running
  useEffect(() => {
    const active = jobs.filter((j) => j.status === "running" && running.current.has(j.id)).length;
    const next = jobs.filter((j) => j.status === "queued").slice(0, Math.max(0, CONCURRENCY - active));
    for (const j of next) {
      running.current.add(j.id);
      setJobs((all) => all.map((x) => (x.id === j.id ? { ...x, status: "running", startedAt: Date.now() } : x)));
      generateOnDemand({ taskType: j.taskType, level: j.level, topic: j.topic, focus: j.focus }).then((r) => {
        running.current.delete(j.id);
        setJobs((all) =>
          all.map((x) =>
            x.id !== j.id
              ? x
              : r.ok
                ? { ...x, status: "done", itemId: r.itemId, costUsd: (x.costUsd ?? 0) + (r.costUsd ?? 0), finishedAt: Date.now() }
                : r.reason === "rejected" && (x.tries ?? 0) < MAX_RETRIES
                  ? { ...x, status: "queued", tries: (x.tries ?? 0) + 1, costUsd: (x.costUsd ?? 0) + (r.costUsd ?? 0), message: "Retrying: the first draft failed the quality check" }
                  : { ...x, status: "failed", message: r.message, costUsd: (x.costUsd ?? 0) + (r.costUsd ?? 0), finishedAt: Date.now() },
          ),
        );
        // stop the rest of the batch when the budget is exhausted
        if (!r.ok && r.reason === "budget")
          setJobs((all) =>
            all.map((x) => (x.batchId === j.batchId && x.status === "queued" ? { ...x, status: "failed", message: r.message } : x)),
          );
      });
    }
  }, [jobs]);

  const enqueue = useCallback<JobsApi["enqueue"]>((r, count = 1) => {
    const batchId = uid();
    const now = Date.now();
    setJobs((all) => [
      ...all,
      ...Array.from({ length: Math.max(1, Math.min(10, count)) }, () => ({
        id: uid(),
        batchId,
        ...r,
        status: "queued" as const,
        startedAt: now,
      })),
    ]);
    return batchId;
  }, []);

  const api = useMemo<JobsApi>(
    () => ({
      jobs,
      enqueue,
      dismiss: (id) => setJobs((all) => all.filter((j) => j.id !== id)),
      clearFinished: () => setJobs((all) => all.filter((j) => j.status === "queued" || j.status === "running")),
      batch: (batchId) => (batchId ? jobs.filter((j) => j.batchId === batchId) : []),
      ready,
    }),
    [jobs, enqueue, ready],
  );

  return <Ctx value={api}>{children}</Ctx>;
}

export function useJobs(): JobsApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useJobs must be used inside JobsProvider");
  return v;
}
