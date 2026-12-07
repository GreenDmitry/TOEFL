"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadClips } from "@/lib/audio/client";
import { Icon } from "../icons";

export interface Clip {
  path: string;
  duration_sec: number;
  pause_after_sec: number;
}

type AudioCtx = typeof AudioContext;
const getCtx = (): AudioCtx | undefined =>
  typeof window === "undefined"
    ? undefined
    : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtx }).webkitAudioContext;

/**
 * Plays an item's clips back-to-back with Web Audio (precise gaps, works on
 * iOS once started from a tap). Play once by default; `replay` allows
 * replaying and Space to pause/resume (practice mode).
 */
export function ListeningAudio({
  clips,
  replay,
  onEnded,
  onClip,
  label = "Play audio",
}: {
  clips: Clip[];
  replay: boolean;
  onEnded: () => void;
  /** index of the clip currently playing (−1 when idle) */
  onClip?: (i: number) => void;
  label?: string;
}) {
  const [state, setState] = useState<"loading" | "ready" | "playing" | "paused" | "done" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const raw = useRef<ArrayBuffer[] | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const timing = useRef<{ start: number; total: number; ends: number[] }>({ start: 0, total: 1, ends: [] });
  const raf = useRef(0);
  const playedOnce = useRef(false);
  const total = clips.reduce((s, c) => s + c.duration_sec + c.pause_after_sec, 0);
  // Stable identity: reload only when the actual clip paths change (not on every render).
  const pathsKey = clips.map((c) => c.path).join("|");
  const clipsRef = useRef(clips);
  useEffect(() => {
    clipsRef.current = clips;
  });

  useEffect(() => {
    let alive = true;
    loadClips(pathsKey.split("|"))
      .then((b) => {
        if (!alive) return;
        raw.current = b;
        setState("ready");
      })
      .catch((e) => {
        if (!alive) return;
        setError(String((e as Error).message ?? e));
        setState("error");
      });
    return () => {
      alive = false;
      cancelAnimationFrame(raf.current);
      ctx.current?.close().catch(() => {});
    };
  }, [pathsKey]);

  // Animation-frame loop kept in a ref (it re-schedules itself).
  const tickRef = useRef<() => void>(() => {});
  useEffect(() => {
    tickRef.current = () => {
      const c = ctx.current;
      if (!c) return;
      const t = c.currentTime - timing.current.start;
      setProgress(Math.max(0, Math.min(1, t / timing.current.total)));
      onClip?.(timing.current.ends.findIndex((end) => t < end));
      if (t >= timing.current.total) {
        setState("done");
        onClip?.(-1);
        onEnded();
        return;
      }
      raf.current = requestAnimationFrame(() => tickRef.current());
    };
  }, [onClip, onEnded]);
  const tick = useCallback(() => tickRef.current(), []);

  const play = useCallback(async () => {
    const Ctx = getCtx();
    if (!Ctx || !raw.current) return;
    if (playedOnce.current && !replay) return;
    try {
      ctx.current?.close().catch(() => {});
      // iOS mutes Web Audio when the silent switch is on unless the audio session
      // is "playback" (Safari 17+ Audio Session API); harmless elsewhere.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = "playback";
      const c = new Ctx(); // created inside the tap handler: required by iOS Safari
      ctx.current = c;
      await c.resume();
      // decodeAudioData detaches its input, so decode copies (allows replay)
      const buffers = await Promise.all(raw.current.map((b) => c.decodeAudioData(b.slice(0))));
      let t = c.currentTime + 0.15;
      const start = t;
      const ends: number[] = [];
      buffers.forEach((buf, i) => {
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(t);
        t += buf.duration;
        ends.push(t - start);
        t += clipsRef.current[i]?.pause_after_sec ?? 0;
      });
      timing.current = { start, total: t - start, ends };
      playedOnce.current = true;
      setState("playing");
      raf.current = requestAnimationFrame(tick);
    } catch (e) {
      setError(`Could not play the audio: ${(e as Error).message}`);
      setState("error");
    }
  }, [replay, tick]);

  const togglePause = useCallback(async () => {
    const c = ctx.current;
    if (!c || !replay) return;
    if (state === "playing") {
      await c.suspend();
      cancelAnimationFrame(raf.current);
      setState("paused");
    } else if (state === "paused") {
      await c.resume();
      setState("playing");
      raf.current = requestAnimationFrame(tick);
    }
  }, [replay, state, tick]);

  // Space = play/pause in practice mode (plan §5 shortcuts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (state === "ready") {
        e.preventDefault();
        play();
      } else if (replay && (state === "playing" || state === "paused")) {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, replay, play, togglePause]);

  const fmt = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const canPlay = state === "ready" || (state === "done" && replay);

  return (
    <div className="rounded-2xl border border-border bg-surface-2/60 p-4">
      <div className="flex items-center gap-4">
        <button
          onClick={state === "playing" || state === "paused" ? togglePause : play}
          disabled={!(canPlay || (replay && (state === "playing" || state === "paused")))}
          aria-label={state === "done" ? "Replay audio" : state === "playing" ? "Pause" : label}
          className="grid size-14 shrink-0 place-items-center rounded-full bg-sec-listening text-white shadow-md transition-transform active:scale-95 disabled:opacity-40"
        >
          {state === "loading" ? (
            <span className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          ) : state === "playing" ? (
            replay ? (
              <span className="flex gap-1">
                <span className="h-5 w-1.5 rounded bg-white" />
                <span className="h-5 w-1.5 rounded bg-white" />
              </span>
            ) : (
              <Icon name="listening" className="size-6" />
            )
          ) : (
            <svg viewBox="0 0 24 24" className="ml-0.5 size-6 fill-current" aria-hidden>
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {state === "loading" && "Loading audio…"}
            {state === "ready" && (replay ? "Tap to play (practice mode: replay allowed)" : "Tap to play — you can listen once")}
            {state === "playing" && (replay ? "Playing… (Space to pause)" : "Listening…")}
            {state === "paused" && "Paused"}
            {state === "done" && (replay ? "Finished — tap to replay" : "Audio finished")}
            {state === "error" && "Audio unavailable"}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-sec-listening transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="tabular mt-1 text-[11px] text-muted">
            {fmt(progress * total)} / {fmt(total)} · AI-generated voices
          </p>
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-bad">{error}</p>}
    </div>
  );
}
