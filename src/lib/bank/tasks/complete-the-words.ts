import { z } from "zod";
import { countWords, firstSentenceEnd, normalise, rangeIssue } from "../text";
import type { BuiltItem, TaskDefinition } from "../types";

const CATEGORIES = ["morphology", "collocation", "function_word", "vocabulary"] as const;

export const CtwGen = z.object({
  title: z.string().describe("Short neutral title of the paragraph's topic"),
  paragraph: z
    .string()
    .describe("The complete academic paragraph, 70–90 words. Plain prose, no lists, no headings."),
  blanks: z
    .array(
      z.object({
        word: z
          .string()
          .describe("A word from the paragraph, exactly as it appears, after the first sentence. Letters only."),
        prefix_length: z.number().int().describe("Letters shown to the test taker: 2 or 3"),
        category: z.enum(CATEGORIES),
        note: z.string().describe("One short sentence: what this blank tests and why the answer is the only fit"),
      }),
    )
    .describe("Exactly 10 words to truncate, in the order they appear in the paragraph"),
});
export type CtwGen = z.infer<typeof CtwGen>;

export const CtwSegment = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("blank"), id: z.number().int(), prefix: z.string(), missing: z.number().int() }),
]);
export const CtwContent = z.object({ title: z.string(), segments: z.array(CtwSegment) });
export const CtwKey = z.object({
  blanks: z.array(z.object({ id: z.number().int(), word: z.string(), answer: z.string() })),
});
export const CtwExplanation = z.object({
  blanks: z.array(z.object({ id: z.number().int(), category: z.enum(CATEGORIES), note: z.string() })),
});
export type CtwContent = z.infer<typeof CtwContent>;
export type CtwKey = z.infer<typeof CtwKey>;

export const CtwBlind = z.object({
  words: z.array(z.string()).describe("The full word for each blank, in order (blank 1 … blank 10)"),
});
type CtwBlind = z.infer<typeof CtwBlind>;

interface Located {
  start: number;
  end: number;
  word: string;
  prefix: number;
}

/** Finds each blank word in order (whole-word match) after the first sentence. */
function locate(g: CtwGen): { found: Located[]; issues: string[] } {
  const issues: string[] = [];
  const found: Located[] = [];
  let cursor = firstSentenceEnd(g.paragraph);
  for (const [i, b] of g.blanks.entries()) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}'’-])${b.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}'’-])`, "u");
    const rest = g.paragraph.slice(cursor);
    const m = re.exec(rest);
    if (!m) {
      issues.push(`blank ${i + 1} "${b.word}" not found after the first sentence (in order)`);
      continue;
    }
    const start = cursor + m.index;
    found.push({ start, end: start + b.word.length, word: b.word, prefix: b.prefix_length });
    cursor = start + b.word.length;
  }
  return { found, issues };
}

export const completeTheWords: TaskDefinition<CtwGen, CtwBlind> = {
  taskType: "complete_the_words",
  section: "reading",
  genSchema: CtwGen,
  blindSchema: CtwBlind,
  objective: true,

  formatCheck(g) {
    const issues: string[] = [];
    const wc = countWords(g.paragraph);
    const r = rangeIssue("paragraph length (words)", wc, 65, 95);
    if (r) issues.push(r);
    if (g.blanks.length !== 10) issues.push(`expected exactly 10 blanks, got ${g.blanks.length}`);
    for (const [i, b] of g.blanks.entries()) {
      if (!/^\p{L}+$/u.test(b.word)) issues.push(`blank ${i + 1} "${b.word}" must be letters only`);
      if (b.prefix_length !== 2 && b.prefix_length !== 3) issues.push(`blank ${i + 1} prefix_length must be 2 or 3`);
      if (b.word.length < b.prefix_length + 2) issues.push(`blank ${i + 1} "${b.word}" too short for a ${b.prefix_length}-letter prefix`);
    }
    const lower = g.blanks.map((b) => b.word.toLowerCase());
    if (new Set(lower).size !== lower.length) issues.push("the same word is used for two blanks");
    const fw = g.blanks.filter((b) => b.category === "function_word").length;
    if (fw < 2) issues.push(`only ${fw} function-word blanks (expected at least 2)`);
    if (new Set(g.blanks.map((b) => b.category)).size < 3) issues.push("blanks should cover at least 3 categories");
    const { found, issues: locIssues } = locate(g);
    issues.push(...locIssues);
    // A capitalised word is fine at a sentence start (However, Although…); elsewhere it is likely a proper noun.
    for (const f of found) {
      const before = g.paragraph.slice(0, f.start).trimEnd();
      if (/^\p{Lu}/u.test(f.word) && before && !/[.!?]$/.test(before))
        issues.push(`"${f.word}" looks like a proper noun (capitalised mid-sentence)`);
    }
    return issues;
  },

  build(g) {
    const { found } = locate(g);
    const segments: z.infer<typeof CtwSegment>[] = [];
    let pos = 0;
    found.forEach((f, id) => {
      if (f.start > pos) segments.push({ type: "text", text: g.paragraph.slice(pos, f.start) });
      segments.push({ type: "blank", id, prefix: f.word.slice(0, f.prefix), missing: f.word.length - f.prefix });
      pos = f.end;
    });
    if (pos < g.paragraph.length) segments.push({ type: "text", text: g.paragraph.slice(pos) });
    const content: CtwContent = { title: g.title, segments };
    const answer_key: CtwKey = {
      blanks: found.map((f, id) => ({ id, word: f.word, answer: f.word.slice(f.prefix) })),
    };
    const explanation = {
      blanks: g.blanks.slice(0, found.length).map((b, id) => ({ id, category: b.category, note: b.note })),
    };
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
        "Each numbered blank shows the first letters of a word; every underscore is one missing letter. Give the complete word for each blank.",
      text,
    };
  },

  compareBlind(built, blind) {
    const key = (built.answer_key as CtwKey).blanks;
    const issues: string[] = [];
    if (blind.words.length !== key.length) issues.push(`validator returned ${blind.words.length} words for ${key.length} blanks`);
    key.forEach((k, i) => {
      const got = blind.words[i];
      if (!got || normalise(got) !== normalise(k.word))
        issues.push(`blank ${i + 1}: key "${k.word}", blind solver wrote "${got ?? "—"}" (second defensible answer?)`);
    });
    return { match: issues.length === 0, issues };
  },
};

/** Deterministic answer check used by the practice UI: case-insensitive missing letters. */
export function checkCtwAnswer(answer: string, input: string): boolean {
  return normalise(input) === normalise(answer);
}
