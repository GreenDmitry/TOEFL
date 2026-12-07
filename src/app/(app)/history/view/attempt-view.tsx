"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { TASK_SPECS } from "@config/exam";
import { loadAttempt, type AttemptRow, type ResponseRow } from "@/lib/practice/history";
import { PageHeader } from "@/components/ui";
import { ReviewItem } from "@/components/practice/review-item";

/** Opens one past attempt in full (plan §5.8). */
export function AttemptView() {
  const id = useSearchParams().get("id");
  const [data, setData] = useState<{ attempt: AttemptRow; responses: ResponseRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (id) loadAttempt(id).then(setData).catch((e) => setError(String(e.message)));
  }, [id]);

  if (!id) return <p className="text-sm text-muted">No session selected.</p>;
  if (error) return <p className="text-sm text-bad">Could not load this session: {error}</p>;
  if (!data) return <div className="h-40 animate-pulse rounded-xl bg-surface-2" />;
  const m = data.attempt.meta;
  return (
    <>
      <PageHeader
        title={m.task_type ? TASK_SPECS[m.task_type].label : "Session"}
        subtitle={
          <>
            <Link href="/history" className="hover:underline">
              History
            </Link>{" "}
            · {new Date(data.attempt.started_at).toLocaleString()} · {m.level}
            {m.total ? ` · ${m.correct}/${m.total}` : ""}
            {typeof m.band === "number" ? ` · band ${m.band.toFixed(1)}` : ""}
          </>
        }
      />
      {data.responses.length === 0 ? (
        <p className="text-sm text-muted">No answers were recorded in this session.</p>
      ) : (
        <div className="space-y-4">
          {data.responses.map((r) => (
            <ReviewItem key={r.id} r={r} />
          ))}
        </div>
      )}
    </>
  );
}
