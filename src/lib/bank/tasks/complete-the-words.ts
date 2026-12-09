import { z } from "zod";
import { countWords, firstSentenceEnd, normalise, rangeIssue } from "../text";
import type { BuiltItem, TaskDefinition } from "../types";

const CATEGORIES = ["morphology", "collocation", "function_word", "vocabulary"] as const;
export const BLANK_COUNT = 10;

/**
 * 2026 format (ETS): the first sentence is intact; after it, the second half
 * of every second word is deleted (10 words). The generator only writes the
 * paragraph; the app applies the deletion rule, so the format is always exact.
 */
export const CtwGen = z.object({
  title: z.string().describe("Short neutral title of the paragraph's topic"),
  paragraph: z
    .string()
    .describe("The complete academic paragraph, 70–90 words. Plain prose, no lists, no headings, no digits."),
});
export type CtwGen = z.infer<typeof CtwGen>;

export const CtwSegment = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("blank"), id: z.number().int(), prefix: z.string(), missing: z.number().int() }),
]);
export const CtwContent = z.object({ title: z.string(), segments: z.array(CtwSegment) });
export const CtwKey = z.object({
  blanks: z.array(
    z.object({
      id: z.number().int(),
      word: z.string(),
      answer: z.string(),
      /** other missing-letter strings a careful reviewer found equally correct */
      alternatives: z.array(z.string()).optional(),
    }),
  ),
});
export const CtwExplanation = z.object({
  blanks: z.array(z.object({ id: z.number().int(), category: z.enum(CATEGORIES), note: z.string() })),
});
export type CtwContent = z.infer<typeof CtwContent>;
export type CtwKey = z.infer<typeof CtwKey>;

export const CtwBlind = z.object({
  blanks: z
    .array(
      z.object({
        word: z.string().describe("The full word you would write for this blank"),
        also_fits: z
          .array(z.string())
          .describe("Other full words that fit the shown letters, the exact length, the grammar and the meaning equally well; [] if none"),
        category: z.enum(CATEGORIES).describe("What the blank mainly tests"),
        note: z.string().describe("One short sentence for the learner: why this word is the answer"),
      }),
    )
    .describe("One entry per blank, in order (blank 1 … blank 10)"),
});
type CtwBlind = z.infer<typeof CtwBlind>;

interface Cut {
  start: number;
  end: number;
  word: string;
  keep: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/**
 * C-test deletion: starting with the 2nd word after the first sentence,
 * every second word loses its second half (odd lengths lose the bigger half).
 * Words that cannot be cut (one letter, digits, hyphens/apostrophes, proper
 * nouns) are left intact and the next word is cut instead.
 */
export function cTestCuts(paragraph: string, count = BLANK_COUNT): Cut[] {
  const from = firstSentenceEnd(paragraph);
  const cuts: Cut[] = [];
  let k = 0; // position among the words after the first sentence
  let owed = false; // an uncuttable word was skipped: cut the next eligible one
  for (const m of paragraph.slice(from).matchAll(WORD)) {
    if (cuts.length >= count) break;
    const word = m[0];
    const start = from + (m.index ?? 0);
    const due = owed || k % 2 === 1;
    k++;
    if (!due) continue;
    const before = paragraph.slice(0, start).trimEnd();
    const sentenceStart = !before || /[.!?]$/.test(before);
    const eligible = /^\p{L}{2,}$/u.test(word) && (sentenceStart || !/^\p{Lu}/u.test(word));
    if (!eligible) {
      owed = true;
      continue;
    }
    owed = false;
    cuts.push({ start, end: start + word.length, word, keep: Math.floor(word.length / 2) });
    k = 0; // restart the alternation after each cut: intact, cut, intact, cut…
  }
  return cuts;
}

/** Heuristic category, used only when no reviewer note is available. */
const FUNCTION_WORDS = new Set(
  "a an the and or but nor so yet for of in on at to by from with without within between among through during despite although though while whereas because since unless until if when where which who whom whose that this these those it its they their them there here than as however therefore moreover thus hence also not only both either neither each every some any all most many much more less such".split(
    " ",
  ),
);
export function guessCategory(word: string): (typeof CATEGORIES)[number] {
  const w = word.toLowerCase();
  if (FUNCTION_WORDS.has(w)) return "function_word";
  if (/(ly|tion|sion|ment|ness|ity|ive|ous|al|ize|ise|ed|ing|es|s)$/.test(w) && w.length > 4) return "morphology";
  return "vocabulary";
}

export const completeTheWords: TaskDefinition<CtwGen, CtwBlind> = {
  taskType: "complete_the_words",
  section: "reading",
  genSchema: CtwGen,
  blindSchema: CtwBlind,
  objective: true,

  formatCheck(g) {
    const issues: string[] = [];
    const r = rangeIssue("paragraph length (words)", countWords(g.paragraph), 65, 95);
    if (r) issues.push(r);
    if (/\d/.test(g.paragraph)) issues.push("write numbers as words (no digits)");
    const cuts = cTestCuts(g.paragraph);
    if (cuts.length < BLANK_COUNT)
      issues.push(`only ${cuts.length} words can be truncated after the first sentence: make the paragraph after the first sentence longer`);
    // Answer leakage: a truncated content word that also appears in full elsewhere in the text.
    const words = [...g.paragraph.matchAll(WORD)].map((m) => ({ w: m[0].toLowerCase(), at: m.index ?? 0 }));
    for (const c of cuts) {
      const w = c.word.toLowerCase();
      if (w.length < 4 || FUNCTION_WORDS.has(w)) continue;
      const stem = w.slice(0, Math.max(4, w.length - 2));
      const leak = words.find((x) => x.at !== c.start && x.w.startsWith(stem));
      if (leak) issues.push(`the truncated word "${c.word}" is given away by "${leak.w}" elsewhere in the paragraph: use a different word in one of the two places`);
    }
    const first = g.paragraph.slice(0, firstSentenceEnd(g.paragraph));
    if (countWords(first) < 8) issues.push("the first (intact) sentence is too short: it must introduce the topic");
    return issues;
  },

  build(g) {
    const cuts = cTestCuts(g.paragraph);
    const segments: z.infer<typeof CtwSegment>[] = [];
    let pos = 0;
    cuts.forEach((c, id) => {
      if (c.start > pos) segments.push({ type: "text", text: g.paragraph.slice(pos, c.start) });
      segments.push({ type: "blank", id, prefix: c.word.slice(0, c.keep), missing: c.word.length - c.keep });
      pos = c.end;
    });
    if (pos < g.paragraph.length) segments.push({ type: "text", text: g.paragraph.slice(pos) });
    const content: CtwContent = { title: g.title, segments };
    const answer_key: CtwKey = { blanks: cuts.map((c, id) => ({ id, word: c.word, answer: c.word.slice(c.keep) })) };
    // Replaced by the reviewer's notes after validation (compareBlind → explanationPatch).
    const explanation = { blanks: cuts.map((c, id) => ({ id, category: guessCategory(c.word), note: "" })) };
    return { content, answer_key, explanation, dedupText: `${g.title}\n${g.paragraph}` };
  },

  blindView(built: BuiltItem) {
    const c = built.content as CtwContent;
    let n = 0;
    const text = c.segments
      .map((s) => (s.type === "text" ? s.text : `[${++n}] ${s.prefix}${"_".repeat(s.missing)}`))
      .join("");
    return {
      instructions:
        "Each numbered blank shows the first half of a word; every underscore is one missing letter. Give the complete word for each blank.",
      text,
    };
  },

  compareBlind(built, blind) {
    const key = (built.answer_key as CtwKey).blanks;
    const content = built.content as CtwContent;
    const shape = new Map(content.segments.flatMap((s) => (s.type === "blank" ? [[s.id, s] as const] : [])));
    const issues: string[] = [];
    if (blind.blanks.length !== key.length) issues.push(`validator returned ${blind.blanks.length} words for ${key.length} blanks`);
    const fits = (id: number, w: string) => {
      const s = shape.get(id)!;
      return w.length === s.prefix.length + s.missing && normalise(w).startsWith(normalise(s.prefix));
    };
    const blanks = key.map((k) => {
      const b = blind.blanks[k.id];
      if (!b) return k;
      // A different but valid fill is accepted as an alternative instead of rejecting the item.
      const others = [b.word, ...b.also_fits].filter((w) => normalise(w) !== normalise(k.word) && fits(k.id, w));
      if (normalise(b.word) !== normalise(k.word) && !fits(k.id, b.word))
        issues.push(`blank ${k.id + 1}: reviewer wrote "${b.word}", which does not match the shown letters`);
      const prefixLen = shape.get(k.id)!.prefix.length;
      const alternatives = [...new Set(others.map((w) => w.slice(prefixLen).toLowerCase()))];
      return alternatives.length ? { ...k, alternatives } : k;
    });
    const explanation = {
      blanks: key.map((k) => {
        const b = blind.blanks[k.id];
        return { id: k.id, category: b?.category ?? guessCategory(k.word), note: b?.note ?? "" };
      }),
    };
    return { match: issues.length === 0, issues, answerKeyPatch: { blanks }, explanationPatch: explanation };
  },
};

/** Deterministic answer check used by the practice UI: case-insensitive missing letters (or an accepted alternative). */
export function checkCtwAnswer(answer: string | { answer: string; alternatives?: string[] }, input: string): boolean {
  const ok = typeof answer === "string" ? [answer] : [answer.answer, ...(answer.alternatives ?? [])];
  return ok.some((a) => normalise(input) === normalise(a));
}
