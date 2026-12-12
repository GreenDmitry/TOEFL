"use client";

/** Expandable "How it works" note listing the rules that run in the background. */
export function RulesNote({ title, rules, open = false }: { title: string; rules: string[]; open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-border bg-surface-2/50 text-sm" data-no-lookup>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-muted hover:text-fg">
        <span className="grid size-5 place-items-center rounded-full bg-accent-soft text-[11px] font-bold text-accent">?</span>
        <span className="font-medium">{title}</span>
        <span className="ml-auto text-xs transition-transform group-open:rotate-180">▾</span>
      </summary>
      <ol className="list-decimal space-y-1.5 border-t border-border py-3 pl-8 pr-4 text-muted">
        {rules.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ol>
    </details>
  );
}
