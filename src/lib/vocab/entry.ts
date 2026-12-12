import { z } from "zod";

/** One dictionary entry, as returned by the lookup model and stored on vocab cards. */
export const WordEntry = z.object({
  // field order matters: the card streams in this order (translation first)
  headword: z.string(),
  translation_ru: z.string(),
  part_of_speech: z.string(),
  ipa: z.string(),
  definition: z.string(),
  in_context: z.string(),
  examples: z.array(z.string()),
  collocations: z.array(z.string()),
  level: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]),
});
export type WordEntry = z.infer<typeof WordEntry>;

/** Normalised lookup key: lowercase letters, apostrophes and inner hyphens/spaces only. */
export function normTerm(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z' -]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^['\s-]+|['\s-]+$/g, "");
}

/** The sentence around a tapped word, trimmed to a sensible size (it is part of the cache key). */
export function sentenceAround(text: string, index: number): string {
  const before = text.slice(0, index);
  const start = Math.max(before.lastIndexOf(". "), before.lastIndexOf("? "), before.lastIndexOf("! "), before.lastIndexOf("\n")) + 1;
  const rest = text.slice(index);
  const m = /[.?!\n](\s|$)/.exec(rest);
  const end = m ? index + m.index + 1 : text.length;
  return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 300);
}

export const CAMBRIDGE_URL = (term: string) =>
  `https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(term.trim().toLowerCase().replace(/\s+/g, "-"))}`;

/** Fields that are already complete in a JSON object still being streamed. */
export function partialEntry(text: string): Partial<WordEntry> {
  const out: Record<string, unknown> = {};
  for (const m of text.matchAll(/"(\w+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    try {
      out[m[1]] = JSON.parse(`"${m[2]}"`);
    } catch {}
  }
  for (const m of text.matchAll(/"(\w+)"\s*:\s*(\[(?:\s*"(?:[^"\\]|\\.)*"\s*,?)*\s*\])/g)) {
    try {
      out[m[1]] = JSON.parse(m[2]);
    } catch {}
  }
  // string values inside arrays were also caught by the first pattern: keep only real keys
  return Object.fromEntries(Object.entries(out).filter(([k]) => k in WordEntry.shape)) as Partial<WordEntry>;
}
