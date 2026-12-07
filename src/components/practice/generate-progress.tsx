"use client";
import { useEffect, useState } from "react";

/**
 * Progress for one on-demand generation. The server does the steps in one
 * request, so the stages are timed estimates (shown as such), not live events.
 */
const BASE = [
  { at: 0, label: "Writing the exercise" },
  { at: 10, label: "Checking format and duplicates" },
  { at: 22, label: "A second AI is solving it without the answers" },
  { at: 60, label: "Fixing a detail the reviewer flagged" },
];
const WITH_AUDIO = [...BASE.slice(0, 3), { at: 50, label: "Recording the voices" }, { at: 90, label: "Fixing a detail the reviewer flagged" }];

export function GenerateProgress({ audio = false }: { audio?: boolean }) {
  const STAGES = audio ? WITH_AUDIO : BASE;
  const expected = audio ? 110 : 70;
  const [t, setT] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setT(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const current = STAGES.reduce((acc, s, i) => (t >= s.at ? i : acc), 0);
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <ol className="space-y-2">
        {STAGES.map((s, i) => (
          <li key={s.label} className={`flex items-center gap-3 text-sm ${i > current ? "text-muted/60" : ""}`}>
            <span
              className={`grid size-5 place-items-center rounded-full text-[10px] ${
                i < current ? "bg-good text-white" : i === current ? "bg-accent text-accent-fg" : "bg-surface-2"
              }`}
            >
              {i < current ? "✓" : i === current ? <span className="size-1.5 animate-pulse rounded-full bg-current" /> : ""}
            </span>
            {s.label}
          </li>
        ))}
      </ol>
      <div className="h-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-accent transition-all duration-500" style={{ width: `${Math.min(95, (t / expected) * 100)}%` }} />
      </div>
      <p className="tabular text-xs text-muted">
        {t} s · usually {audio ? "30–150" : "15–90"} s · stages are estimates
      </p>
    </div>
  );
}
