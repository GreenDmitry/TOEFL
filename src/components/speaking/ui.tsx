"use client";
import { useEffect, useRef, useState } from "react";
import type { AssessedWord } from "@/lib/speech/metrics";

/** Live microphone level (bars) while recording. */
export function LevelMeter({ read, active }: { read: () => number; active: boolean }) {
  const [lvl, setLvl] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      setLvl(read());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [read, active]);
  return (
    <div className="flex h-8 items-end gap-1" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className={`w-1.5 rounded-full transition-[height] duration-75 ${lvl * 12 > i ? "bg-bad" : "bg-surface-2"}`}
          style={{ height: `${30 + i * 6}%` }}
        />
      ))}
    </div>
  );
}

/** Seconds left, counting down from `total` while `running`. */
export function useCountdown(total: number, running: boolean, key: unknown) {
  const [left, setLeft] = useState(total);
  const start = useRef(0);
  useEffect(() => {
    if (!running) return;
    start.current = performance.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restart the countdown for a new recording
    setLeft(total);
    const t = setInterval(() => setLeft(Math.max(0, total - (performance.now() - start.current) / 1000)), 200);
    return () => clearInterval(t);
  }, [total, running, key]);
  return left;
}

const ERR_STYLE: Record<string, string> = {
  Omission: "text-bad line-through decoration-2",
  Mispronunciation: "bg-warn/20 underline decoration-warn decoration-wavy",
  Insertion: "text-muted italic",
  UnexpectedBreak: "border-r-2 border-warn",
  MissingBreak: "",
  Monotone: "",
};

/** Reference words coloured by Azure's verdict (omitted, mispronounced, inserted). */
export function AssessedText({ words, fallback }: { words: AssessedWord[]; fallback: string }) {
  if (!words.length) return <span className="text-muted">{fallback}</span>;
  return (
    <span>
      {words.map((w, i) => (
        <span
          key={i}
          title={`${w.error === "None" ? "OK" : w.error} · accuracy ${Math.round(w.accuracy)}`}
          className={`${ERR_STYLE[w.error] ?? ""} rounded px-px`}
        >
          {w.word}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

export function ScoreChips({ scores }: { scores: Record<string, number> }) {
  return (
    <span className="flex flex-wrap gap-1.5 text-[11px] text-muted">
      {Object.entries(scores).map(([k, v]) => (
        <span key={k} className="tabular rounded-md bg-surface-2 px-1.5 py-0.5">
          {k} {Math.round(v)}
        </span>
      ))}
    </span>
  );
}

/** Plays a saved recording or a blob URL. */
export function PlayButton({ src, label }: { src: string | null | (() => Promise<string | null>); label: string }) {
  const [busy, setBusy] = useState(false);
  const el = useRef<HTMLAudioElement | null>(null);
  return (
    <button
      type="button"
      className="rounded-lg border border-border px-2 py-1 text-xs text-muted hover:text-fg disabled:opacity-50"
      disabled={busy || src === null}
      onClick={async () => {
        setBusy(true);
        try {
          const url = typeof src === "function" ? await src() : src;
          if (!url) return;
          el.current?.pause();
          el.current = new Audio(url);
          await el.current.play();
        } finally {
          setBusy(false);
        }
      }}
    >
      ▶ {label}
    </button>
  );
}
