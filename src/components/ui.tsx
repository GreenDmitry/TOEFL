import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold leading-tight tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`shadow-card min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-6 ${className}`}>{children}</section>;
}

export function CardTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-2">
      <h2 className="text-sm font-semibold">{children}</h2>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg shadow-sm transition-all hover:bg-accent-strong active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-medium shadow-sm transition-colors hover:bg-surface-2 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45",
  ghost:
    "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-45",
};

export const inputClass =
  "w-full min-w-0 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base sm:text-sm outline-none transition-shadow focus:border-accent focus:ring-4 focus:ring-accent/15";

/** Section colour + icon (Reading blue, Listening violet, Writing amber, Speaking green). */
export const SECTION_STYLE = {
  reading: { text: "text-sec-reading", bg: "bg-sec-reading", soft: "bg-sec-reading/10", icon: "reading" },
  listening: { text: "text-sec-listening", bg: "bg-sec-listening", soft: "bg-sec-listening/10", icon: "listening" },
  writing: { text: "text-sec-writing", bg: "bg-sec-writing", soft: "bg-sec-writing/10", icon: "writing" },
  speaking: { text: "text-sec-speaking", bg: "bg-sec-speaking", soft: "bg-sec-speaking/10", icon: "speaking" },
} as const;

export function Pill({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "good" | "muted" }) {
  const t = tone === "good" ? "bg-good/10 text-good" : tone === "muted" ? "bg-surface-2 text-muted" : "bg-accent-soft text-accent";
  return <span className={`tabular inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${t}`}>{children}</span>;
}

export function ComingSoon({ phase, children }: { phase: number; children: ReactNode }) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">Phase {phase}</span>
        <p className="text-sm text-muted">{children}</p>
      </div>
    </Card>
  );
}
