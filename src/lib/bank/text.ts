/** Small, deterministic text helpers shared by format checks and UIs. */

/** Words = runs of letters/digits (apostrophes and hyphens kept inside words). */
export function words(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];
}

export const countWords = (text: string) => words(text).length;

/** Index just past the first sentence terminator (., !, ?) that is followed by whitespace or the end. */
export function firstSentenceEnd(text: string): number {
  const m = /[.!?](?=\s|$)/.exec(text);
  return m ? m.index + 1 : text.length;
}

export const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** Deterministic PRNG (mulberry32) so builds/shuffles are reproducible per item. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function shuffle<T>(arr: readonly T[], seed: number): T[] {
  const r = rng(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Approximate a range check with a tolerance, returning an issue string or null. */
export function rangeIssue(label: string, n: number, min: number, max: number): string | null {
  return n < min || n > max ? `${label} is ${n} (expected ${min}–${max})` : null;
}
