"use client";
import Link from "next/link";
import { SECTION_ORDER, SECTION_SPECS, taskTypesForSection, TASK_SPECS } from "@config/exam";
import { Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { InstallHint } from "@/components/install-hint";
import { daysUntil, useProfile } from "@/lib/hooks/use-profile";
import { useUsage } from "@/lib/hooks/use-usage";
import { useEffect, useState } from "react";
import { drillFor, weakSpots, type WeakSpot } from "@/lib/practice/history";
import { categoryLabel } from "@/lib/practice/score";

export default function DashboardPage() {
  const { profile, loading } = useProfile();
  const { usage } = useUsage();
  const [weak, setWeak] = useState<WeakSpot[] | null>(null);
  useEffect(() => {
    weakSpots().then((w) => setWeak(w.slice(0, 5))).catch(() => setWeak([]));
  }, []);
  const days = daysUntil(profile?.exam_date ?? null);
  const target = profile?.target_band ?? 5.5;

  return (
    <>
      <PageHeader title="Dashboard" subtitle="TOEFL iBT — new format (since 21 Jan 2026), 1–6 band scale" />
      <InstallHint />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardTitle>Target</CardTitle>
          <div className="tabular text-3xl font-semibold">{target.toFixed(1)}</div>
          <p className="mt-1 text-xs text-muted">Overall = mean of 4 sections, rounded to nearest 0.5</p>
        </Card>
        <Card>
          <CardTitle>Exam date</CardTitle>
          {loading ? (
            <div className="h-9 w-24 animate-pulse rounded bg-surface-2" />
          ) : days === null ? (
            <Link href="/settings" className="text-sm text-accent underline-offset-2 hover:underline">
              Set your exam date →
            </Link>
          ) : (
            <>
              <div className="tabular text-3xl font-semibold">{days >= 0 ? days : "—"}</div>
              <p className="mt-1 text-xs text-muted">
                {days >= 0 ? `days to go · ${profile?.exam_date}` : `exam date ${profile?.exam_date} has passed`}
              </p>
            </>
          )}
        </Card>
        <Card>
          <CardTitle>AI budget today</CardTitle>
          {usage ? (
            <>
              <div className="tabular text-3xl font-semibold">${usage.todayUsd.toFixed(2)}</div>
              <p className="mt-1 text-xs text-muted">of ${usage.dailyBudgetUsd.toFixed(2)} daily cap</p>
            </>
          ) : (
            <div className="h-9 w-24 animate-pulse rounded bg-surface-2" />
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <CardTitle hint="Predicted bands appear after the diagnostic (Phase 5)">Sections vs target</CardTitle>
        <ul className="divide-y divide-border">
          {SECTION_ORDER.map((s) => {
            const spec = SECTION_SPECS[s];
            return (
              <li
                key={s}
                className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3 sm:grid-cols-[6rem_1fr_auto_4rem] sm:items-center"
              >
                <div className="font-medium">{spec.label}</div>
                <div className="tabular text-right text-sm text-muted sm:order-last">— / {target.toFixed(1)}</div>
                <div className="col-span-2 text-xs text-muted sm:col-span-1">
                  {taskTypesForSection(s)
                    .map((t) => TASK_SPECS[t].label)
                    .join(" · ")}
                </div>
                <div className="tabular col-span-2 text-xs text-muted sm:col-span-1 sm:text-right">
                  ~{spec.approxItems} items · {spec.timeLimitSec / 60} min{spec.adaptive ? " · adaptive" : ""}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="mt-4">
        <CardTitle hint={<Link href="/weak-spots" className="hover:underline">All weak spots →</Link>}>Top weak spots</CardTitle>
        {!weak ? (
          <div className="h-16 animate-pulse rounded bg-surface-2" />
        ) : weak.length === 0 ? (
          <p className="text-sm text-muted">No mistakes logged yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {weak.map((w) => (
              <li key={w.category} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex-1">{categoryLabel(w.category)}</span>
                <span className="tabular text-muted">{w.total}×</span>
                <Link href={`/practice/${drillFor(w)}`} className="text-accent hover:underline">
                  Practise
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/practice" className={buttonClass.primary}>
          Quick practice
        </Link>
        <Link href="/settings" className={buttonClass.secondary}>
          Settings
        </Link>
      </div>
    </>
  );
}
