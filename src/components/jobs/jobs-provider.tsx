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
/** the generation route's maxDuration (300 s) plus a margin */
const SERVER_LIMIT_MS = 330_000;
const POLL_MS = 10_000;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function JobsProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<GenJob[]>([]);
  const running = useRef(new Set<string>());
  /** item ids already matched to a job (so two jobs never take the same item) */
  const claimed = useRef(new Set<string>());
  const [ready, setReady] = useState(false);


  useEffect(() => {
    // only after the saved jobs are restored, or an early write would wipe them
    if (ready) localStorage.setItem(KEY, JSON.stringify(jobs.slice(-30)));
  }, [jobs, ready]);

  /**
   * The request was cut off (app in the background, reload, network drop) but the
   * server keeps generating: watch the bank for the item instead of failing the job.
   * Items are matched by task type + level + creation time, each claimed once.
   */
  const recover = (j: GenJob) => {
    if (running.current.has(j.id)) return; // already being watched
    running.current.add(j.id);
    const update = (patch: Partial<GenJob>) => setJobs((all) => all.map((x) => (x.id === j.id ? { ...x, ...patch } : x)));
    update({ status: "running", message: "Connection lost — waiting for the server to finish" });
    const finish = (patch: Partial<GenJob>) => {
      running.current.delete(j.id);
      update(patch);
    };
    const poll = async () => {
      const { data } = await supabaseBrowser()
        .from("items")
        .select("id, status")
        .eq("task_type", j.taskType)
        .eq("cefr_level", j.level)
        .gte("created_at", new Date(j.startedAt - 5_000).toISOString())
        .order("created_at")
        .limit(20)
        .then(
          (r) => r,
          () => ({ data: null }),
        );
      const hit = (data ?? []).find((r) => !claimed.current.has(r.id) && (r.status === "validated" || r.status === "rejected"));
      const pendingAudio = (data ?? []).some((r) => !claimed.current.has(r.id) && r.status === "draft");
      if (hit) {
        claimed.current.add(hit.id);
        if (hit.status === "validated") return finish({ status: "done", itemId: hit.id, message: undefined, finishedAt: Date.now() });
        return finish(
          (j.tries ?? 0) < MAX_RETRIES
            ? { status: "queued", tries: (j.tries ?? 0) + 1, message: "Retrying: the first draft failed the quality check" }
            : { status: "failed", message: "The new exercise didn't pass the quality check.", finishedAt: Date.now() },
        );
      }
      // the server gives up after SERVER_LIMIT_MS; audio items may still be recording
      if (Date.now() - j.startedAt < SERVER_LIMIT_MS || pendingAudio) return void setTimeout(poll, POLL_MS);
      // nothing arrived (e.g. a duplicate was discarded): run it again once
      finish(
        (j.tries ?? 0) < MAX_RETRIES
          ? { status: "queued", tries: (j.tries ?? 0) + 1, message: undefined }
          : { status: "failed", message: "The generation was interrupted. Try again.", finishedAt: Date.now() },
      );
    };
    void poll();
  };

  // restore + recover jobs interrupted by a full page reload
  useEffect(() => {
    let saved: GenJob[] = [];
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore persisted jobs once
    setReady(true);
    if (!saved.length) return;
    // queued jobs were never sent: run them; running ones may have finished on the server
    for (const j of saved) if (j.itemId) claimed.current.add(j.itemId);
    setJobs(saved);
    for (const j of saved) if (j.status === "running") recover(j);
  }, []);

  // scheduler: keep up to CONCURRENCY jobs running
  useEffect(() => {
    const active = jobs.filter((j) => j.status === "running" && running.current.has(j.id)).length;
    const next = jobs.filter((j) => j.status === "queued").slice(0, Math.max(0, CONCURRENCY - active));
    for (const j of next) {
      running.current.add(j.id);
      setJobs((all) => all.map((x) => (x.id === j.id ? { ...x, status: "running", startedAt: Date.now() } : x)));
      const startedAt = Date.now();
      generateOnDemand({ taskType: j.taskType, level: j.level, topic: j.topic, focus: j.focus }).then((r) => {
        running.current.delete(j.id);
        if (!r.ok && r.reason === "network") return recover({ ...j, startedAt });
        if (r.ok) claimed.current.add(r.itemId);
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
