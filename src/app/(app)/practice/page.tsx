"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CEFR_LEVELS, SECTION_ORDER, SECTION_SPECS, TASK_SPECS, taskTypesForSection, type Section } from "@config/exam";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { fetchStock } from "@/lib/practice/client";
import { Icon } from "@/components/icons";
import { PageHeader, Pill, SECTION_STYLE, buttonClass } from "@/components/ui";
import { GenerateDialog } from "@/components/practice/generate-dialog";
import { PausedBanner } from "@/components/practice/paused-banner";

const PHASE_OF: Record<string, number> = { speaking: 4 };

/** Practice hub: every section with its task types, bank stock, and on-demand generation. */
export default function PracticePage() {
  const [stock, setStock] = useState<Record<string, Record<string, number>> | null>(null);
  const [dialog, setDialog] = useState<Section | null>(null);
  useEffect(() => {
    fetchStock().then(setStock).catch(() => setStock({}));
  }, []);

  return (
    <>
      <PageHeader title="Practice" subtitle="Untimed drills with feedback after every item — or generate a fresh exercise on demand" />
      <PausedBanner />
      <div className="grid gap-5 xl:grid-cols-2">
        {SECTION_ORDER.map((section) => {
          const st = SECTION_STYLE[section];
          const spec = SECTION_SPECS[section];
          const soon = PHASE_OF[section];
          return (
            <section key={section} className="shadow-card overflow-hidden rounded-2xl border border-border bg-surface">
              <header className="flex items-center gap-3 border-b border-border px-5 py-4">
                <span className={`grid size-10 place-items-center rounded-xl ${st.soft} ${st.text}`}>
                  <Icon name={st.icon} className="size-5" />
                </span>
                <div className="flex-1">
                  <h2 className="font-semibold tracking-tight">{spec.label}</h2>
                  <p className="text-xs text-muted">
                    ~{spec.approxItems} items · {spec.timeLimitSec / 60} min{spec.adaptive ? " · adaptive" : ""}
                  </p>
                </div>
                {soon ? (
                  <Pill tone="muted">Phase {soon}</Pill>
                ) : (
                  <button className={`${buttonClass.secondary} px-3 py-2 text-xs`} onClick={() => setDialog(section)}>
                    <Icon name="sparkles" className={`size-4 ${st.text}`} />
                    Generate new exercise
                  </button>
                )}
              </header>
              <ul className="divide-y divide-border">
                {taskTypesForSection(section).map((t) => {
                  const ready = PHASE2_TASK_TYPES.includes(t);
                  const s = stock?.[t] ?? {};
                  const row = (
                    <div className={`flex items-center gap-4 px-5 py-3.5 ${ready ? "transition-colors group-hover:bg-surface-2" : "opacity-55"}`}>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{TASK_SPECS[t].label}</p>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted">{TASK_SPECS[t].summary}</p>
                      </div>
                      {ready ? (
                        <div className="hidden gap-1 sm:flex">
                          {CEFR_LEVELS.map((l) => (
                            <Pill key={l} tone={stock ? ((s[l] ?? 0) > 0 ? "default" : "muted") : "muted"}>
                              {l} {stock ? (s[l] ?? 0) : "·"}
                            </Pill>
                          ))}
                        </div>
                      ) : null}
                      {ready && <Icon name="chevron" className="size-4 shrink-0 text-muted" />}
                    </div>
                  );
                  return (
                    <li key={t}>
                      {ready ? (
                        <Link href={`/practice/${t}`} className="group block">
                          {row}
                        </Link>
                      ) : (
                        row
                      )}
                    </li>
                  );
                })}
              </ul>
              {soon && <p className="border-t border-border px-5 py-2.5 text-xs text-muted">Coming in Phase {soon}</p>}
            </section>
          );
        })}
      </div>
      {dialog && <GenerateDialog section={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}
