"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CEFR_LEVELS, TASK_SPECS, type CefrLevel, type Section, type TaskType } from "@config/exam";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { ResponseRow } from "@/lib/practice/history";
import { ReviewItem } from "@/components/practice/review-item";
import { PageHeader, buttonClass, inputClass } from "@/components/ui";

interface Row {
  id: string;
  task_type: TaskType;
  section: Section;
  cefr_level: CefrLevel;
  difficulty: number;
  status: string;
  topic: string | null;
  content: unknown;
  answer_key: unknown;
  explanation: unknown;
  validator_report: { issues?: string[]; models?: { generate?: string; validate?: string[] | string }; cost_usd?: number } | null;
}

/** The answer a perfect test taker would give, so the review view shows the key as "your answer". */
function keyAsAnswer(r: Row): unknown {
  const k = r.answer_key as Record<string, unknown> | null;
  if (!k) return { text: "" };
  if (r.task_type === "complete_the_words") return { blanks: (k.blanks as { answer: string }[]).map((b) => b.answer) };
  if (r.task_type === "build_a_sentence") return { order: k.order };
  return { answers: k.answers };
}

/**
 * Item bank review (Phase 2 acceptance: manual review of a random sample per
 * task type). Shows the item with its key, explanations and validator notes;
 * a bad item can be retired so it never appears in practice.
 */
export default function BankReviewPage() {
  const [taskType, setTaskType] = useState<TaskType>("complete_the_words");
  const [level, setLevel] = useState<CefrLevel | "all">("all");
  const [status, setStatus] = useState<"validated" | "rejected" | "retired">("validated");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [seed, setSeed] = useState(0);

  const load = useCallback(async () => {
    setRows(null);
    let q = supabaseBrowser()
      .from("items")
      .select("id, task_type, section, cefr_level, difficulty, status, topic, content, answer_key, explanation, validator_report")
      .eq("task_type", taskType)
      .eq("status", status)
      .limit(500);
    if (level !== "all") q = q.eq("cefr_level", level);
    const { data } = await q;
    const all = (data ?? []) as Row[];
    // random sample of 10
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    setRows(all.slice(0, 10));
  }, [taskType, level, status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- (re)load the sample when filters change
    load();
  }, [load, seed]);

  const setItemStatus = async (id: string, s: string) => {
    await supabaseBrowser().from("items").update({ status: s }).eq("id", id);
    setRows((r) => r?.filter((x) => x.id !== id) ?? null);
  };

  return (
    <>
      <PageHeader
        title="Item bank review"
        subtitle={
          <>
            <Link href="/settings" className="hover:underline">
              Settings
            </Link>{" "}
            · random sample of 10 — retire anything that is wrong, ambiguous or off-format
          </>
        }
      />
      <div className="mb-5 flex flex-wrap gap-3">
        <select aria-label="Task type" className={`${inputClass} w-auto`} value={taskType} onChange={(e) => setTaskType(e.target.value as TaskType)}>
          {PHASE2_TASK_TYPES.map((t) => (
            <option key={t} value={t}>
              {TASK_SPECS[t].label}
            </option>
          ))}
        </select>
        <select aria-label="Level" className={`${inputClass} w-auto`} value={level} onChange={(e) => setLevel(e.target.value as CefrLevel | "all")}>
          <option value="all">All levels</option>
          {CEFR_LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select aria-label="Status" className={`${inputClass} w-auto`} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="validated">Validated</option>
          <option value="rejected">Rejected</option>
          <option value="retired">Retired</option>
        </select>
        <button className={buttonClass.secondary} onClick={() => setSeed((s) => s + 1)}>
          New sample
        </button>
      </div>

      {!rows ? (
        <div className="h-40 animate-pulse rounded-xl bg-surface-2" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No items with these filters.</p>
      ) : (
        <div className="space-y-5">
          {rows.map((r) => {
            const fake: ResponseRow = {
              id: r.id,
              user_answer: keyAsAnswer(r),
              is_correct: true,
              time_ms: null,
              scores: null,
              feedback: null,
              created_at: "",
              item: r,
            };
            const v = r.validator_report;
            const validators = Array.isArray(v?.models?.validate) ? v?.models?.validate.join(" + ") : v?.models?.validate;
            const expectations = (r.explanation as { expectations?: string[] } | null)?.expectations;
            return (
              <div key={r.id} className="space-y-2">
                <ReviewItem r={fake} />
                <div className="flex flex-wrap items-start gap-x-6 gap-y-2 px-1 text-xs text-muted">
                  <span>Topic: {r.topic ?? "—"}</span>
                  <span>Difficulty: {Math.round(r.difficulty)}</span>
                  {v?.models?.generate && <span>Written by {v.models.generate}</span>}
                  {validators && <span>Checked by {validators}</span>}
                  {typeof v?.cost_usd === "number" && <span>${v.cost_usd.toFixed(3)}</span>}
                  <span className="ml-auto flex gap-2">
                    {status !== "retired" ? (
                      <button className={buttonClass.ghost} onClick={() => setItemStatus(r.id, "retired")}>
                        Retire
                      </button>
                    ) : (
                      <button className={buttonClass.ghost} onClick={() => setItemStatus(r.id, "validated")}>
                        Restore
                      </button>
                    )}
                  </span>
                </div>
                {expectations && (
                  <ul className="list-disc px-6 text-xs text-muted">
                    {expectations.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                )}
                {v?.issues && v.issues.length > 0 && (
                  <ul className="list-disc px-6 text-xs text-warn">
                    {v.issues.slice(0, 6).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
