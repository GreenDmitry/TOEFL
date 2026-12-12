import { GRADE_QUALITY, review, toDateString, type SrsGrade } from "@/lib/adaptive/srs";
import type { VocabRow } from "./client";

/**
 * Vocabulary practice without AI: exercises are built from the saved cards.
 * - en_ru: English word → choose the Russian translation (4 options)
 * - ru_en: Russian translation → type the English word
 * - definition: English definition (+ example with a gap) → type the word
 */
export type VocabMode = "en_ru" | "ru_en" | "definition" | "mixed";
export type Scope = "due" | "recent" | "all";

export const MODE_LABELS: Record<VocabMode, string> = {
  en_ru: "English → Russian",
  ru_en: "Russian → English",
  definition: "Meaning → word",
  mixed: "Mixed",
};

export type Exercise =
  | { kind: "choose_ru"; card: VocabRow; options: string[]; answer: number }
  | { kind: "type_en"; card: VocabRow; prompt: string; hint: string }
  | { kind: "type_from_definition"; card: VocabRow; prompt: string; hint: string };

type Rng = () => number;
const pick = <T>(xs: T[], rnd: Rng) => xs[Math.floor(rnd() * xs.length)];
function shuffle<T>(xs: T[], rnd: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const RECENT_DAYS = 7;

/** Cards for a session: due ones, recently added, or all (least known first). */
export function selectCards(all: VocabRow[], scope: Scope, today: Date, limit = 20): VocabRow[] {
  const day = toDateString(today);
  if (scope === "due") return all.filter((c) => c.srs_due.slice(0, 10) <= day).sort((a, b) => a.mastery - b.mastery).slice(0, limit);
  if (scope === "recent") {
    const since = today.getTime() - RECENT_DAYS * 86_400_000;
    return all
      .filter((c) => new Date(c.created_at).getTime() >= since)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }
  return [...all].sort((a, b) => a.mastery - b.mastery || a.srs_due.localeCompare(b.srs_due)).slice(0, limit);
}

/** The example sentence with the word (and its inflections) replaced by a gap. */
export function gapped(sentence: string, term: string): string {
  const stem = term.length > 4 ? term.slice(0, term.length - 2) : term;
  const re = new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z]*\\b`, "gi");
  return re.test(sentence) ? sentence.replace(re, "_____") : "";
}

const firstRu = (t: string | null) => (t ?? "").split(",")[0].trim();

export function buildExercise(card: VocabRow, mode: VocabMode, deck: VocabRow[], rnd: Rng = Math.random): Exercise {
  const m: Exclude<VocabMode, "mixed"> = mode === "mixed" ? pick(["en_ru", "ru_en", "definition"] as const, rnd) : mode;
  const example = (card.examples ?? []).map((e) => gapped(e, card.term)).find(Boolean) ?? "";
  if (m === "en_ru") {
    const others = shuffle(
      [...new Set(deck.filter((d) => d.id !== card.id && d.translation_ru).map((d) => firstRu(d.translation_ru)))].filter((t) => t && t !== firstRu(card.translation_ru)),
      rnd,
    ).slice(0, 3);
    if (others.length === 3 && card.translation_ru) {
      const options = shuffle([firstRu(card.translation_ru), ...others], rnd);
      return { kind: "choose_ru", card, options, answer: options.indexOf(firstRu(card.translation_ru)) };
    }
    // not enough other words yet: recall instead of choosing
    return { kind: "type_en", card, prompt: card.translation_ru ?? card.definition ?? "", hint: example };
  }
  if (m === "ru_en" && card.translation_ru) return { kind: "type_en", card, prompt: card.translation_ru, hint: example };
  return { kind: "type_from_definition", card, prompt: card.definition ?? card.translation_ru ?? "", hint: example };
}

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Typed answer: exact → correct, a small slip → typo (still counts, graded "hard"), else wrong. */
export function checkTyped(input: string, term: string): "correct" | "typo" | "wrong" {
  const a = input.trim().toLowerCase().replace(/\s+/g, " ");
  const b = term.trim().toLowerCase();
  if (!a) return "wrong";
  if (a === b) return "correct";
  const allowed = b.length >= 9 ? 2 : b.length >= 5 ? 1 : 0;
  return levenshtein(a, b) <= allowed ? "typo" : "wrong";
}

/**
 * How well the word is known (0–1): long review intervals and a good
 * answer record → high. A lapse drops the interval to 1 day, so it falls fast.
 */
export function masteryOf(c: { srs_interval: number; correct: number; wrong: number; reps: number }): number {
  if (c.correct + c.wrong === 0) return 0;
  const retention = 1 - Math.exp(-c.srs_interval / 21);
  const accuracy = (c.correct + 1) / (c.correct + c.wrong + 2);
  const streak = Math.min(1, c.reps / 4);
  return Math.round(Math.min(1, 0.55 * retention + 0.25 * accuracy + 0.2 * streak) * 100) / 100;
}

export function masteryLabel(m: number, seen: boolean): { label: string; tone: string } {
  if (!seen) return { label: "New", tone: "bg-surface-2 text-muted" };
  if (m < 0.3) return { label: "Learning", tone: "bg-bad/15 text-bad" };
  if (m < 0.55) return { label: "Familiar", tone: "bg-warn/15 text-warn" };
  if (m < 0.8) return { label: "Known", tone: "bg-accent-soft text-accent" };
  return { label: "Mastered", tone: "bg-good/15 text-good" };
}

/** Applies one answer to a card: SM-2 schedule + counters + mastery. */
export function applyAnswer(card: VocabRow, grade: SrsGrade, today: Date): Partial<VocabRow> {
  const r = review({ interval: card.srs_interval, ease: Number(card.srs_ease), reps: card.reps }, GRADE_QUALITY[grade], today);
  const ok = grade !== "again";
  const next = {
    srs_interval: r.interval,
    srs_ease: r.ease,
    reps: r.reps,
    srs_due: r.due,
    correct: card.correct + (ok ? 1 : 0),
    wrong: card.wrong + (ok ? 0 : 1),
    last_reviewed_at: today.toISOString(),
  };
  return { ...next, mastery: masteryOf(next) };
}
