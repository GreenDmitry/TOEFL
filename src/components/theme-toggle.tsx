"use client";
import { useState, useSyncExternalStore } from "react";
import { applyTheme, readThemePref, type ThemePref } from "@/lib/theme";

const noop = () => () => {};

export function ThemeToggle() {
  const initial = useSyncExternalStore(noop, readThemePref, () => "system" as ThemePref);
  const [pref, setPref] = useState<ThemePref | null>(null);
  const value = pref ?? initial;
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
      {(["system", "light", "dark"] as const).map((p) => (
        <button
          key={p}
          role="radio"
          aria-checked={value === p}
          onClick={() => {
            setPref(p);
            applyTheme(p);
          }}
          className={`rounded-md px-3 py-1.5 text-sm capitalize ${
            value === p ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-fg"
          }`}
        >
          {p}
        </button>
      ))}
    </div>
  );
}
