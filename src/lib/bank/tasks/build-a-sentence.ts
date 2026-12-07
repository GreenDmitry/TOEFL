import { z } from "zod";
import { countWords, hashString, normalise, rangeIssue, shuffle, words } from "../text";
import type { BuiltItem, TaskDefinition } from "../types";

export const BasGen = z.object({
  speaker_a: z.string().describe('Who speaks first, e.g. "Classmate", "Librarian", "Roommate"'),
  context_line: z.string().describe("What speaker A says: one natural line from a campus or daily-life exchange"),
  answer: z
    .string()
    .describe("Speaker B's full correct reply as ONE sentence, 7–16 words, ending with . or ?"),
  chunks: z
    .array(z.string())
    .describe("The reply split into 5–9 chunks of 1–3 words, IN CORRECT ORDER, without the final punctuation"),
  distractor: z
    .string()
    .describe('Optional extra chunk that does NOT belong (a plausible grammatical trap), or "" for none'),
  focus: z.string().describe("Grammar point tested, e.g. indirect question word order, auxiliary placement"),
});
export type BasGen = z.infer<typeof BasGen>;

export const BasContent = z.object({
  speaker_a: z.string(),
  context_line: z.string(),
  tiles: z.array(z.object({ id: z.number().int(), text: z.string() })),
  final_punct: z.enum([".", "?"]),
});
export const BasKey = z.object({
  order: z.array(z.number().int()),
  alternatives: z.array(z.array(z.number().int())),
  distractor_ids: z.array(z.number().int()),
  sentence: z.string(),
});
export const BasExplanation = z.object({ focus: z.string(), sentence: z.string() });
export type BasContent = z.infer<typeof BasContent>;
export type BasKey = z.infer<typeof BasKey>;

export const BasBlind = z.object({
  best_order: z.array(z.number().int()).describe("Tile ids of the single most natural reply, in order"),
  unused_tile_ids: z.array(z.number().int()).describe("Tile ids that do not belong in the reply"),
  other_correct_orders: z
    .array(z.array(z.number().int()))
    .describe("Every OTHER ordering of the same tiles that is fully grammatical and natural as a reply; [] if none"),
});
type BasBlind = z.infer<typeof BasBlind>;

const stripFinal = (s: string) => s.trim().replace(/[.?!]$/, "");

export const buildASentence: TaskDefinition<BasGen, BasBlind> = {
  taskType: "build_a_sentence",
  section: "writing",
  genSchema: BasGen,
  blindSchema: BasBlind,
  objective: true,

  formatCheck(g) {
    const issues: string[] = [];
    const r = rangeIssue("number of chunks", g.chunks.length, 5, 9);
    if (r) issues.push(r);
    const wc = countWords(g.answer);
    const w = rangeIssue("reply length (words)", wc, 6, 18);
    if (w) issues.push(w);
    if (!/[.?]$/.test(g.answer.trim())) issues.push("reply must end with . or ?");
    g.chunks.forEach((c, i) => {
      const n = words(c).length;
      if (n < 1 || n > 3) issues.push(`chunk ${i + 1} "${c}" has ${n} words (expected 1–3)`);
      if (/[.?!]$/.test(c.trim())) issues.push(`chunk ${i + 1} contains final punctuation`);
    });
    if (normalise(g.chunks.join(" ")) !== normalise(stripFinal(g.answer)))
      issues.push("chunks joined in order do not reproduce the answer sentence");
    const norm = g.chunks.map(normalise);
    if (new Set(norm).size !== norm.length) issues.push("duplicate chunks make the order ambiguous");
    if (g.distractor && norm.includes(normalise(g.distractor))) issues.push("distractor duplicates a real chunk");
    if (g.distractor && words(g.distractor).length > 3) issues.push("distractor longer than 3 words");
    return issues;
  },

  build(g, seed) {
    const all = [...g.chunks, ...(g.distractor ? [g.distractor] : [])];
    // Lowercase the first chunk unless it is "I" or a proper noun-like token, so capitalisation gives no hint.
    const display = all.map((t, i) => (i === 0 && !/^I\b/.test(t) && /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t));
    const ids = all.map((_, i) => i);
    let shuffled = shuffle(ids, seed + hashString(g.answer));
    // never present the tiles already in the correct order
    for (let k = 1; shuffled.slice(0, g.chunks.length).every((id, i) => id === i) && k < 10; k++)
      shuffled = shuffle(ids, seed + k);
    const content: BasContent = {
      speaker_a: g.speaker_a,
      context_line: g.context_line,
      tiles: shuffled.map((id) => ({ id, text: display[id] })),
      final_punct: g.answer.trim().endsWith("?") ? "?" : ".",
    };
    const key: BasKey = {
      order: g.chunks.map((_, i) => i),
      alternatives: [],
      distractor_ids: g.distractor ? [g.chunks.length] : [],
      sentence: g.answer.trim(),
    };
    return {
      content,
      answer_key: key,
      explanation: { focus: g.focus, sentence: g.answer.trim() },
      dedupText: `${g.context_line}\n${g.answer}`,
    };
  },

  blindView(built: BuiltItem) {
    const c = built.content as BasContent;
    return {
      instructions:
        "Speaker B replies to speaker A. Arrange tiles into ONE grammatical, natural reply ending with the given punctuation. Some tiles may not belong.",
      speaker_a: `${c.speaker_a}: ${c.context_line}`,
      tiles: c.tiles.map((t) => ({ id: t.id, text: t.text })),
      final_punctuation: c.final_punct,
    };
  },

  compareBlind(built, blind) {
    const key = built.answer_key as BasKey;
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    const issues: string[] = [];
    const accepted = [blind.best_order, ...blind.other_correct_orders];
    if (!accepted.some((o) => same(o, key.order)))
      issues.push(`blind solver did not accept the key order (best: ${blind.best_order.join(",")})`);
    if (!same([...blind.unused_tile_ids].sort(), [...key.distractor_ids].sort()))
      issues.push(`unused tiles disagree (key ${key.distractor_ids.join(",") || "none"}, solver ${blind.unused_tile_ids.join(",") || "none"})`);
    const alternatives = accepted.filter((o) => !same(o, key.order) && o.length === key.order.length);
    return { match: issues.length === 0, issues, answerKeyPatch: { alternatives } };
  },
};

/** Deterministic check used by the practice UI. */
export function checkBasOrder(key: BasKey, order: number[]): boolean {
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  return same(order, key.order) || key.alternatives.some((alt) => same(order, alt));
}
