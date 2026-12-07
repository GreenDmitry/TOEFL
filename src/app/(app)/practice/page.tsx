"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CEFR_LEVELS, SECTION_ORDER, SECTION_SPECS, TASK_SPECS, taskTypesForSection } from "@config/exam";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { fetchStock } from "@/lib/practice/client";
import { Card, PageHeader } from "@/components/ui";

const PHASE_OF: Record<string, number> = { listening: 3, speaking: 4 };

/** Quick practice hub: every task type, grouped by section, with bank stock. */
export default function PracticePage() {
  const [stock, setStock] = useState<Record<string, Record<string, number>> | null>(null);
  useEffect(() => {
    fetchStock().then(setStock).catch(() => setStock({}));
  }, []);

  return (
    <>
      <PageHeader title="Practice" subtitle="Untimed drills with feedback after every item" />
      <div className="space-y-6">
        {SECTION_ORDER.map((section) => (
          <section key={section}>
            <h2 className="mb-2 text-sm font-semibold">{SECTION_SPECS[section].label}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {taskTypesForSection(section).map((t) => {
                const ready = PHASE2_TASK_TYPES.includes(t);
                const s = stock?.[t] ?? {};
                const body = (
                  <Card className={`h-full ${ready ? "transition-colors hover:border-accent" : "opacity-60"}`}>
                    <p className="font-medium">{TASK_SPECS[t].label}</p>
                    <p className="mt-1 text-sm text-muted">{TASK_SPECS[t].summary}</p>
                    <p className="tabular mt-3 text-xs text-muted">
                      {ready
                        ? stock
                          ? CEFR_LEVELS.map((l) => `${l} ${s[l] ?? 0}`).join(" · ")
                          : "…"
                        : `Coming in Phase ${PHASE_OF[section]}`}
                    </p>
                  </Card>
                );
                return ready ? (
                  <Link key={t} href={`/practice/${t}`} className="block">
                    {body}
                  </Link>
                ) : (
                  <div key={t}>{body}</div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
