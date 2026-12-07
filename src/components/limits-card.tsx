"use client";
import { useEffect, useState } from "react";
import { Card, CardTitle, buttonClass, inputClass } from "./ui";
import type { Profile } from "@/lib/hooks/use-profile";
import type { Usage } from "@/lib/hooks/use-usage";

const MODES = [
  { value: "primary", label: "Standard validator", hint: "Cheaper model checks every item (recommended)" },
  { value: "strong", label: "Strongest model", hint: "The scoring model checks every item (~3× the cost)" },
  { value: "both", label: "Both (strictest)", hint: "An item must pass both models (highest cost, lower yield)" },
] as const;

/**
 * Settings → Limits & AI: in-app spending caps (clamped server-side to the
 * MAX_* ceilings from Vercel) and the item-validator mode.
 */
export function LimitsCard({
  profile,
  usage,
  save,
  onSaved,
}: {
  profile: Profile | null;
  usage: Usage | null;
  save: (p: Partial<Profile>) => Promise<{ error: string | null }>;
  onSaved: () => void;
}) {
  const [daily, setDaily] = useState("");
  const [bank, setBank] = useState("");
  const [mode, setMode] = useState<Profile["validator_mode"]>("primary");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!usage) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the form from the effective server values
    setDaily(String(usage.dailyBudgetUsd));
    setBank(String(usage.bankBudgetUsd));
    setMode(usage.validatorMode);
  }, [usage]);

  if (!usage || !profile) return null;
  const tooHigh = (v: string, max: number) => Number(v) > max;

  return (
    <Card>
      <CardTitle>Limits & AI</CardTitle>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setStatus("Saving…");
          const { error } = await save({
            daily_budget_usd: Math.min(Number(daily), usage.maxDailyBudgetUsd),
            bank_budget_usd: Math.min(Number(bank), usage.maxBankBudgetUsd),
            validator_mode: mode,
          });
          setStatus(error ? `Error: ${error}` : "Saved — applies immediately");
          onSaved();
        }}
      >
        <label className="grid gap-1.5 text-sm">
          <span>
            Daily limit for practice & scoring, USD <span className="text-muted">(max {usage.maxDailyBudgetUsd})</span>
          </span>
          <input
            className={inputClass}
            type="number"
            inputMode="decimal"
            min={0}
            max={usage.maxDailyBudgetUsd}
            step={0.5}
            value={daily}
            onChange={(e) => setDaily(e.target.value)}
          />
          {tooHigh(daily, usage.maxDailyBudgetUsd) && (
            <span className="text-xs text-warn">
              Above the ceiling — it will be saved as {usage.maxDailyBudgetUsd}. Raise MAX_DAILY_BUDGET_USD in Vercel to allow more.
            </span>
          )}
        </label>
        <label className="grid gap-1.5 text-sm">
          <span>
            Monthly limit for item-bank generation, USD <span className="text-muted">(max {usage.maxBankBudgetUsd})</span>
          </span>
          <input
            className={inputClass}
            type="number"
            inputMode="decimal"
            min={0}
            max={usage.maxBankBudgetUsd}
            step={1}
            value={bank}
            onChange={(e) => setBank(e.target.value)}
          />
          {tooHigh(bank, usage.maxBankBudgetUsd) && (
            <span className="text-xs text-warn">
              Above the ceiling — it will be saved as {usage.maxBankBudgetUsd}. Raise MAX_BANK_BUDGET_USD in Vercel to allow more.
            </span>
          )}
        </label>
        <fieldset className="grid gap-2 text-sm">
          <legend className="mb-1.5">Item validation</legend>
          {MODES.map((m) => (
            <label key={m.value} className="flex cursor-pointer items-start gap-2.5">
              <input
                type="radio"
                name="validator_mode"
                className="mt-1 accent-[var(--accent)]"
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
              />
              <span>
                {m.label}
                <span className="block text-xs text-muted">{m.hint}</span>
              </span>
            </label>
          ))}
          <span className="text-xs text-muted">Current: {usage.validatorModels.join(" + ")}</span>
        </fieldset>
        <div className="flex items-center gap-3">
          <button className={buttonClass.primary}>Save limits</button>
          {status && <span className="text-sm text-muted">{status}</span>}
        </div>
        <p className="text-xs text-muted">Set a limit to 0 to pause all paid AI calls of that kind.</p>
      </form>
    </Card>
  );
}
