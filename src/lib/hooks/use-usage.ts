"use client";
import { useEffect, useState } from "react";

export interface Usage {
  todayUsd: number;
  monthUsd: number;
  dailyBudgetUsd: number;
  remainingTodayUsd: number;
  bankMonthUsd: number;
  bankBudgetUsd: number;
  remainingBankUsd: number;
  maxDailyBudgetUsd: number;
  maxBankBudgetUsd: number;
  validatorMode: "primary" | "strong" | "both";
  validatorModels: string[];
  timezone: string;
  byRoute: Record<string, number>;
  calls: number;
}

export function useUsage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch("/api/usage")
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).error ?? r.statusText))))
      .then((u) => alive && setUsage(u))
      .catch((e) => alive && setError(String(e.message ?? e)));
    return () => {
      alive = false;
    };
  }, [tick]);
  return { usage, error, reload: () => setTick((t) => t + 1) };
}
