"use client";
import Dexie, { type Table } from "dexie";

/** Local IndexedDB (plan §1): writing drafts now; cached items/audio in later phases. */
/** Cached audio clip (plan §1: audio blobs in IndexedDB for offline listening). */
export interface AudioClip {
  path: string;
  blob: Blob;
  savedAt: number;
}

export interface Draft {
  itemId: string;
  text: string;
  updatedAt: number;
}

class LocalDb extends Dexie {
  drafts!: Table<Draft, string>;
  audio!: Table<AudioClip, string>;
  constructor() {
    super("toefl-prep");
    this.version(1).stores({ drafts: "itemId, updatedAt" });
    this.version(2).stores({ drafts: "itemId, updatedAt", audio: "path, savedAt" });
  }
}

let db: LocalDb | null = null;
export const localDb = () => (db ??= new LocalDb());

export async function saveDraft(itemId: string, text: string) {
  await localDb().drafts.put({ itemId, text, updatedAt: Date.now() });
}
export async function loadDraft(itemId: string): Promise<string> {
  return (await localDb().drafts.get(itemId))?.text ?? "";
}
/** Item ids with a non-empty unfinished draft, newest first. */
export async function draftItemIds(): Promise<string[]> {
  const all = await localDb().drafts.orderBy("updatedAt").reverse().toArray();
  return all.filter((d) => d.text.trim()).map((d) => d.itemId);
}
export async function clearDraft(itemId: string) {
  await localDb().drafts.delete(itemId);
}
