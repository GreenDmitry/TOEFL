"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { extFor, type Recording } from "./audio-io";

/** Saves a recording to the private audio bucket under the owner's folder; returns its path (or null on failure). */
export async function uploadRecording(itemId: string, n: number, rec: Recording): Promise<string | null> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return null;
  const path = `${uid}/responses/${itemId}/${Date.now()}-${n}.${extFor(rec.mime)}`;
  const { error } = await sb.storage.from("audio").upload(path, rec.blob, { contentType: rec.mime.split(";")[0], upsert: false });
  return error ? null : path;
}

/** Signed URL for playing back a saved recording (History). */
export async function recordingUrl(path: string): Promise<string | null> {
  const { data } = await supabaseBrowser().storage.from("audio").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}
