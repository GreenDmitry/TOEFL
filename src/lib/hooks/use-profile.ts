"use client";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export interface Profile {
  id: string;
  email: string;
  exam_date: string | null;
  target_band: number;
  feedback_lang: "en" | "ru";
  onboarded: boolean;
  daily_budget_usd: number | null;
  bank_budget_usd: number | null;
  validator_mode: "primary" | "strong" | "both";
  daily_minutes: number;
  vocab_mode: "en_ru" | "ru_en" | "definition" | "mixed";
}

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    const { data, error } = await sb.from("profiles").select("*").maybeSingle();
    if (error) setError(error.message);
    setProfile(
      data
        ? {
            ...data,
            target_band: Number(data.target_band),
            daily_budget_usd: data.daily_budget_usd == null ? null : Number(data.daily_budget_usd),
            bank_budget_usd: data.bank_budget_usd == null ? null : Number(data.bank_budget_usd),
          }
        : null,
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load();
  }, [load]);

  const save = useCallback(
    async (patch: Partial<Omit<Profile, "id" | "email">>) => {
      if (!profile) return { error: "No profile" };
      const { error } = await supabaseBrowser().from("profiles").update(patch).eq("id", profile.id);
      if (!error) setProfile({ ...profile, ...patch });
      return { error: error?.message ?? null };
    },
    [profile],
  );

  return { profile, error, loading, save, reload: load };
}

export function daysUntil(date: string | null): number | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}
