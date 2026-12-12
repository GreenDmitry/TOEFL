"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardTitle, PageHeader, buttonClass, inputClass } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { InstallHint } from "@/components/install-hint";
import { BankPanel } from "@/components/bank-panel";
import { LimitsCard } from "@/components/limits-card";
import { AiAssistantsCard } from "@/components/ai-assistants-card";
import { useReplay } from "@/components/practice/listening-player";
import { setReplayPref } from "@/lib/audio/client";
import { useProfile } from "@/lib/hooks/use-profile";
import { useUsage } from "@/lib/hooks/use-usage";
import { supabaseBrowser } from "@/lib/supabase/client";
import { MODE_LABELS, type VocabMode } from "@/lib/vocab/practice";

const BANDS = [4, 4.5, 5, 5.5, 6];

interface Health {
  config: {
    openai: boolean;
    models: Record<string, boolean>;
    azure: boolean;
    dailyBudgetUsd: number;
    budgetTimezone: string;
  };
}

export default function SettingsPage() {
  const router = useRouter();
  const { profile, loading, save } = useProfile();
  const { usage, error: usageError, reload: reloadUsage } = useUsage();
  const [health, setHealth] = useState<Health | null>(null);
  const [form, setForm] = useState({
    exam_date: "",
    target_band: 5.5,
    feedback_lang: "en" as "en" | "ru",
    daily_minutes: 30,
    vocab_mode: "mixed" as VocabMode,
  });
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (profile)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- seed form once the profile loads
      setForm({
        exam_date: profile.exam_date ?? "",
        target_band: profile.target_band,
        feedback_lang: profile.feedback_lang,
        daily_minutes: profile.daily_minutes ?? 30,
        vocab_mode: profile.vocab_mode ?? "mixed",
      });
  }, [profile]);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  return (
    <>
      <PageHeader title="Settings" subtitle={profile?.email} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Exam & goals</CardTitle>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setStatus("Saving…");
              const { error } = await save({
                exam_date: form.exam_date || null,
                target_band: form.target_band,
                feedback_lang: form.feedback_lang,
                daily_minutes: form.daily_minutes,
                vocab_mode: form.vocab_mode,
                onboarded: true,
              });
              setStatus(error ? `Error: ${error}` : "Saved");
            }}
          >
            <label className="grid gap-1.5 text-sm">
              Exam date
              <input
                type="date"
                className={inputClass}
                value={form.exam_date}
                onChange={(e) => setForm({ ...form, exam_date: e.target.value })}
                disabled={loading}
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              Study time per day
              <select
                className={inputClass}
                value={form.daily_minutes}
                onChange={(e) => setForm({ ...form, daily_minutes: Number(e.target.value) })}
                disabled={loading}
              >
                {[15, 20, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Vocabulary practice
              <select
                className={inputClass}
                value={form.vocab_mode}
                onChange={(e) => setForm({ ...form, vocab_mode: e.target.value as VocabMode })}
                disabled={loading}
              >
                {(Object.keys(MODE_LABELS) as VocabMode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Target overall band
              <select
                className={inputClass}
                value={form.target_band}
                onChange={(e) => setForm({ ...form, target_band: Number(e.target.value) })}
                disabled={loading}
              >
                {BANDS.map((b) => (
                  <option key={b} value={b}>
                    {b.toFixed(1)}
                    {b === 5.5 ? " (C1, ≈107+ on the old scale)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Feedback language
              <select
                className={inputClass}
                value={form.feedback_lang}
                onChange={(e) => setForm({ ...form, feedback_lang: e.target.value as "en" | "ru" })}
                disabled={loading}
              >
                <option value="en">English</option>
                <option value="ru">Russian (explanations only; items stay in English)</option>
              </select>
            </label>
            <div className="flex items-center gap-3">
              <button className={buttonClass.primary} disabled={loading}>
                Save
              </button>
              {status && <span className="text-sm text-muted">{status}</span>}
            </div>
          </form>
        </Card>

        <Card>
          <CardTitle hint={usage ? `day boundary: ${usage.timezone}` : undefined}>AI usage & budget</CardTitle>
          {usageError && <p className="text-sm text-bad">Could not load usage: {usageError}</p>}
          {usage && (
            <>
              <div className="mb-2 flex items-baseline justify-between text-sm">
                <span>Today</span>
                <span className="tabular">
                  ${usage.todayUsd.toFixed(2)} / ${usage.dailyBudgetUsd.toFixed(2)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={`h-full ${usage.todayUsd >= usage.dailyBudgetUsd ? "bg-bad" : "bg-accent"}`}
                  style={{ width: `${Math.min(100, (usage.todayUsd / usage.dailyBudgetUsd) * 100)}%` }}
                />
              </div>
              <div className="mt-3 flex justify-between text-sm">
                <span>This month</span>
                <span className="tabular">${usage.monthUsd.toFixed(2)}</span>
              </div>
              <div className="mt-3 flex justify-between text-sm">
                <span>Item bank (this month)</span>
                <span className="tabular">
                  ${usage.bankMonthUsd.toFixed(2)} / ${usage.bankBudgetUsd.toFixed(2)}
                </span>
              </div>
              <p className="mt-3 text-xs text-muted">
                Practice and scoring stop at the daily cap; bank generation has its own monthly budget ({usage.calls}{" "}
                calls this month).
              </p>
            </>
          )}
        </Card>

        <Card>
          <CardTitle>Integrations</CardTitle>
          {health ? (
            <ul className="grid gap-1.5 text-sm">
              <Status ok={health.config.openai} label="OpenAI API key" />
              {Object.entries(health.config.models).map(([k, v]) => (
                <Status key={k} ok={v} label={`Model: ${k}`} />
              ))}
              <Status ok={health.config.azure} label="Azure Speech" />
            </ul>
          ) : (
            <p className="text-sm text-muted">Loading…</p>
          )}
          <p className="mt-3 text-xs text-muted">Keys live only in server environment variables.</p>
        </Card>

        <LimitsCard profile={profile} usage={usage} save={save} onSaved={reloadUsage} />
        <AiAssistantsCard />

        <BankPanel />

        <Card>
          <CardTitle>App</CardTitle>
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm">Theme</span>
              <ThemeToggle />
            </div>
            <ReplayToggle />
            <InstallHint always />
            <button
              className={buttonClass.secondary}
              onClick={async () => {
                await supabaseBrowser().auth.signOut();
                router.replace("/login");
                router.refresh();
              }}
            >
              Sign out
            </button>
          </div>
        </Card>
      </div>
    </>
  );
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`size-2 rounded-full ${ok ? "bg-good" : "bg-border"}`} />
      <span className={ok ? "" : "text-muted"}>{label}</span>
      {!ok && <span className="text-xs text-muted">— not set</span>}
    </li>
  );
}

function ReplayToggle() {
  const replay = useReplay();
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>
        Listening replay
        <span className="block text-xs text-muted">Off = play once, like the real test</span>
      </span>
      <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={replay} onChange={(e) => setReplayPref(e.target.checked)} />
    </label>
  );
}
