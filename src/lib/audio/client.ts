"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { localDb } from "@/lib/local-db";

/**
 * Loads item audio clips: IndexedDB first (offline), otherwise signed URLs
 * from the private "audio" bucket, then caches them.
 */
export async function loadClips(paths: string[]): Promise<ArrayBuffer[]> {
  const db = localDb();
  const cached = await db.audio.bulkGet(paths);
  const missing = paths.filter((_, i) => !cached[i]);
  const fetched = new Map<string, Blob>();
  if (missing.length) {
    const { data, error } = await supabaseBrowser().storage.from("audio").createSignedUrls(missing, 3600);
    if (error) throw error;
    await Promise.all(
      (data ?? []).map(async (d) => {
        if (!d.signedUrl || !d.path) throw new Error(`no URL for ${d.path}`);
        const res = await fetch(d.signedUrl);
        if (!res.ok) throw new Error(`audio download failed (${res.status})`);
        const blob = await res.blob();
        fetched.set(d.path, blob);
      }),
    );
    await db.audio.bulkPut([...fetched].map(([path, blob]) => ({ path, blob, savedAt: Date.now() })));
  }
  return Promise.all(paths.map((p, i) => (cached[i]?.blob ?? fetched.get(p)!).arrayBuffer()));
}

/** Practice-mode replay preference (default: play once, like the real test). */
export const REPLAY_KEY = "listening-replay";
export const getReplay = () => {
  try {
    return localStorage.getItem(REPLAY_KEY) === "1";
  } catch {
    return false;
  }
};
export const setReplayPref = (on: boolean) => {
  try {
    localStorage.setItem(REPLAY_KEY, on ? "1" : "0");
    window.dispatchEvent(new Event("listening-replay"));
  } catch {}
};
