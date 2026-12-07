"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { drillFor, weakSpots, type WeakSpot } from "@/lib/practice/history";
import { categoryLabel } from "@/lib/practice/score";
import { Card, PageHeader, buttonClass } from "@/components/ui";

function Trend({ w }: { w: WeakSpot }) {
  if (!w.prev7 && !w.last7) return <span className="text-xs text-muted">older</span>;
  if (w.last7 > w.prev7) return <span className="text-xs text-bad">▲ {w.last7} this week</span>;
  if (w.last7 < w.prev7) return <span className="text-xs text-good">▼ {w.last7} this week (was {w.prev7})</span>;
  return <span className="text-xs text-muted">= {w.last7} this week</span>;
}

/** Weak spots (plan §4.4, §5.11): error categories ranked, with trend and a one-click drill. */
export default function WeakSpotsPage() {
  const [rows, setRows] = useState<WeakSpot[] | null>(null);
  useEffect(() => {
    weakSpots().then(setRows).catch(() => setRows([]));
  }, []);
  const max = Math.max(1, ...(rows ?? []).map((r) => r.total));
  return (
    <>
      <PageHeader title="Weak spots" subtitle="Your most frequent mistakes over the last 60 days" />
      {!rows ? (
        <div className="h-32 animate-pulse rounded-xl bg-surface-2" />
      ) : rows.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">No mistakes logged yet — they appear here after your first practice sessions.</p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((w) => (
            <li key={w.category} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3">
              <div className="min-w-48 flex-1">
                <p className="font-medium">{categoryLabel(w.category)}</p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full bg-warn" style={{ width: `${(w.total / max) * 100}%` }} />
                </div>
              </div>
              <span className="tabular w-16 text-right text-sm">{w.total}×</span>
              <span className="w-44">
                <Trend w={w} />
              </span>
              <Link href={`/practice/${drillFor(w)}`} className={buttonClass.secondary}>
                Practise
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">Targeted drills generated for a single error category arrive in Phase 5.</p>
    </>
  );
}
