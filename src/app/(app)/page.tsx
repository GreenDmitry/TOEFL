"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SECTION_ORDER, SECTION_SPECS } from "@config/exam";
import { Card, CardTitle, buttonClass, SECTION_STYLE } from "@/components/ui";
import { Icon } from "@/components/icons";
import { InstallHint } from "@/components/install-hint";
import { PausedBanner } from "@/components/practice/paused-banner";
import { daysUntil, useProfile } from "@/lib/hooks/use-profile";
import { useUsage } from "@/lib/hooks/use-usage";
import { drillFor, practiceStats, weakSpots, type SectionStat, type WeakSpot } from "@/lib/practice/history";
import { categoryLabel } from "@/lib/practice/score";

const PHASE_OF: Record<string, number> = { speaking: 4 };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const { profile, loading } = useProfile();
  const { usage } = useUsage();
  const [weak, setWeak] = useState<WeakSpot[] | null>(null);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof practiceStats>> | null>(null);
  useEffect(() => {
    weakSpots().then((w) => setWeak(w.slice(0, 5))).catch(() => setWeak([]));
    practiceStats().then(setStats).catch(() => setStats({ sections: {}, streak: 0, last7: 0 }));
  }, []);
  // time-dependent: compute in the browser after mount, never during prerender
  const [hello, setHello] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only clock read
    setHello(greeting());
  }, []);
  const days = daysUntil(profile?.exam_date ?? null);
  const target = profile?.target_band ?? 5.5;

  return (
    <>
      <h1 className="sr-only">Dashboard</h1>
      <InstallHint />
      <PausedBanner />

      {/* Hero */}
      <section className="shadow-card relative mb-5 overflow-hidden rounded-3xl border border-border bg-surface p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-gradient-to-br from-accent/20 to-sec-listening/10 blur-2xl" />
        <div className="relative grid gap-6 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <p className="h-5 text-sm text-muted">{hello}</p>
            <p className="mt-1 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">
              {loading ? (
                <span className="inline-block h-9 w-64 animate-pulse rounded-lg bg-surface-2 align-middle" />
              ) : days === null ? (
                "Let's set your exam date"
              ) : days >= 0 ? (
                <>
                  <span className="tabular text-accent">{days}</span> days to your exam
                </>
              ) : (
                "Your exam date has passed"
              )}
            </p>
            <p className="mt-2 max-w-md text-sm text-muted">
              Target overall band <span className="font-semibold text-fg">{target.toFixed(1)}</span> — the mean of four
              sections, rounded to the nearest 0.5.
              {days === null && (
                <>
                  {" "}
                  <Link href="/settings" className="text-accent hover:underline">
                    Set it in Settings →
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="flex gap-3 sm:flex-col sm:items-stretch">
            <Link href="/practice" className={`${buttonClass.primary} flex-1`}>
              <Icon name="practice" className="size-4" /> Practise now
            </Link>
            <Link href="/weak-spots" className={`${buttonClass.secondary} flex-1`}>
              <Icon name="target" className="size-4" /> Weak spots
            </Link>
          </div>
        </div>
        <div className="relative mt-6 grid grid-cols-3 gap-3 border-t border-border pt-5 text-sm">
          <Stat label="Day streak" value={stats ? String(stats.streak) : "…"} />
          <Stat label="Sessions this week" value={stats ? String(stats.last7) : "…"} />
          <Stat label="AI spend today" value={usage ? `$${usage.todayUsd.toFixed(2)}` : "…"} hint={usage ? `of $${usage.dailyBudgetUsd.toFixed(2)}` : undefined} />
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        {/* Sections */}
        <Card>
          <CardTitle hint="last 30 days · band predictions after the diagnostic (Phase 5)">Your sections</CardTitle>
          <ul className="space-y-4">
            {SECTION_ORDER.map((s) => (
              <SectionRow key={s} section={s} stat={stats?.sections[s]} target={target} />
            ))}
          </ul>
        </Card>

        {/* Weak spots */}
        <Card>
          <CardTitle hint={<Link href="/weak-spots" className="hover:underline">All →</Link>}>Top weak spots</CardTitle>
          {!weak ? (
            <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
          ) : weak.length === 0 ? (
            <p className="text-sm text-muted">No mistakes logged yet — they appear here after your first sessions.</p>
          ) : (
            <ul className="space-y-1">
              {weak.map((w) => (
                <li key={w.category}>
                  <Link
                    href={drillFor(w)}
                    className="group flex items-center gap-3 rounded-xl px-2 py-2 text-sm transition-colors hover:bg-surface-2"
                  >
                    <span className="grid size-7 place-items-center rounded-lg bg-warn/10 text-xs font-semibold text-warn">{w.total}</span>
                    <span className="flex-1">{categoryLabel(w.category)}</span>
                    <span className="text-xs font-medium text-accent opacity-0 transition-opacity group-hover:opacity-100">Drill</span>
                    <Icon name="chevron" className="size-4 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="tabular text-xl font-semibold tracking-tight">{value}</p>
      <p className="text-xs text-muted">
        {label}
        {hint && <span className="tabular"> · {hint}</span>}
      </p>
    </div>
  );
}

function SectionRow({ section, stat, target }: { section: (typeof SECTION_ORDER)[number]; stat?: SectionStat; target: number }) {
  const st = SECTION_STYLE[section];
  const spec = SECTION_SPECS[section];
  const soon = PHASE_OF[section];
  const pct = stat?.total ? Math.round((stat.correct / stat.total) * 100) : null;
  return (
    <li className="flex items-center gap-4">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${st.soft} ${st.text}`}>
        <Icon name={st.icon} className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-medium">{spec.label}</p>
          <p className="tabular text-xs text-muted">
            {soon
              ? `Phase ${soon}`
              : stat?.band != null
                ? `band ≈ ${stat.band.toFixed(1)} / ${target.toFixed(1)}`
                : pct != null
                  ? `${pct}% correct · ${stat?.sessions} sessions`
                  : "no practice yet"}
          </p>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div
            className={`h-full rounded-full ${st.bg}`}
            style={{ width: `${soon ? 0 : stat?.band != null ? (stat.band / 6) * 100 : (pct ?? 0)}%` }}
          />
        </div>
      </div>
    </li>
  );
}
