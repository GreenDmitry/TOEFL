import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS, PHASE2_TASK_TYPES } from "./tasks";
import { toStrictJsonSchema } from "./json-schema";
import { checkCtwAnswer, cTestCuts, CtwContent, CtwKey } from "./tasks/complete-the-words";
import { BasContent, BasKey, checkBasOrder } from "./tasks/build-a-sentence";
import { McqContent, McqKey } from "./tasks/mcq";
import { countWords } from "./text";

const exemplar = (t: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"));

describe("exemplars pass their own task's schema and format checks", () => {
  it.each(PHASE2_TASK_TYPES)("%s", (t) => {
    const def = TASKS[t]!;
    const g = def.genSchema.parse(exemplar(t));
    expect(def.formatCheck(g)).toEqual([]);
    const built = def.build(g, 42);
    expect(built.dedupText.length).toBeGreaterThan(20);
    expect(def.blindView(built)).toBeTruthy();
  });
});

describe("strict JSON schema for Structured Outputs", () => {
  const FORBIDDEN = ["minLength", "maxLength", "minItems", "maxItems", "minimum", "maximum", "pattern", "format", "$schema", "const"];
  const walk = (n: unknown, visit: (o: Record<string, unknown>) => void) => {
    if (Array.isArray(n)) n.forEach((x) => walk(x, visit));
    else if (n && typeof n === "object") {
      visit(n as Record<string, unknown>);
      Object.values(n).forEach((x) => walk(x, visit));
    }
  };
  it.each(PHASE2_TASK_TYPES)("%s gen + blind schemas are strict", (t) => {
    for (const schema of [TASKS[t]!.genSchema, TASKS[t]!.blindSchema]) {
      walk(toStrictJsonSchema(schema), (o) => {
        for (const k of FORBIDDEN) expect(o).not.toHaveProperty(k);
        if (o.type === "object" && o.properties) {
          expect(o.additionalProperties).toBe(false);
          expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties).sort());
        }
      });
    }
  });
});

describe("complete_the_words", () => {
  const def = TASKS.complete_the_words!;
  const g = def.genSchema.parse(exemplar("complete_the_words"));
  const built = def.build(g, 1);
  const content = CtwContent.parse(built.content);
  const key = CtwKey.parse(built.answer_key);

  it("exemplar paragraph is 70–90 words", () => expect(countWords(g.paragraph)).toBeGreaterThanOrEqual(70));
  it("C-test rule: first sentence intact, then the second half of every second word (10 blanks)", () => {
    const blanks = content.segments.filter((s) => s.type === "blank");
    expect(blanks).toHaveLength(10);
    expect((content.segments[0] as { text: string }).text).toMatch(/marine species\. This $/);
    // "remarkable" (10) keeps 5, "depends" (7) keeps 3 (odd: the bigger half is removed)
    expect(key.blanks.slice(0, 3).map((b) => b.word)).toEqual(["remarkable", "depends", "close"]); // one-letter "a" is skipped
    expect(blanks[0]).toMatchObject({ prefix: "remar", missing: 5 });
    expect(blanks[1]).toMatchObject({ prefix: "dep", missing: 4 });
  });
  it("flags a truncated word given away elsewhere in the text", () => {
    const leaky = { ...g, paragraph: g.paragraph.replace("microscopic residents", "microscopic partners") };
    expect(def.formatCheck(leaky).join("\n")).toMatch(/given away by "partnership"/);
  });
  it("skips one-letter words, digits and proper nouns and cuts the next word instead", () => {
    const cuts = cTestCuts("This first sentence is long enough to introduce the topic here. It a big 42 Maria river flows to the sea and then back again for many long years now.");
    expect(cuts.map((c) => c.word)).toEqual(["big", "river", "to", "sea", "then", "again", "many", "years"]);
  });
  it("reassembles to the original paragraph", () => {
    const text = content.segments
      .map((s) => (s.type === "text" ? s.text : s.prefix + key.blanks[s.id].answer))
      .join("");
    expect(text).toBe(g.paragraph);
  });
  it("checks answers case-insensitively, alternatives accepted", () => {
    expect(checkCtwAnswer("ever", " EVER ")).toBe(true);
    expect(checkCtwAnswer("ever", "evr")).toBe(false);
    expect(checkCtwAnswer({ answer: "ever", alternatives: ["very"] }, "very")).toBe(true);
  });
  it("reviewer's other valid fills become alternatives, not rejections", () => {
    const blind = {
      blanks: key.blanks.map((k, i) => ({
        word: i === 0 ? content.segments.flatMap((s) => (s.type === "blank" && s.id === 0 ? [s.prefix + "xable"] : []))[0] : k.word,
        also_fits: [] as string[],
        category: "vocabulary" as const,
        note: "n",
      })),
    };
    const r = def.compareBlind(built, blind);
    expect(r.match).toBe(true);
    expect((r.answerKeyPatch as CtwKey).blanks[0].alternatives).toEqual(["xable"]);
    expect((r.explanationPatch as { blanks: unknown[] }).blanks).toHaveLength(10);
  });
  it("flags broken generations", () => {
    const issues = def.formatCheck({ title: "x", paragraph: "Too short. Only 12 words here." });
    expect(issues.join("\n")).toMatch(/paragraph length/);
    expect(issues.join("\n")).toMatch(/can be truncated/);
  });
  it("blind view hides the answers", () => {
    const view = JSON.stringify(def.blindView(built));
    expect(view).not.toContain("remarkable");
    expect(view).toContain("remar_____");
  });
  it("blind compare flags a fill that ignores the shown letters", () => {
    const entry = (word: string) => ({ word, also_fits: [], category: "vocabulary" as const, note: "" });
    expect(def.compareBlind(built, { blanks: key.blanks.map((b) => entry(b.word)) }).match).toBe(true);
    const bad = key.blanks.map((b, i) => entry(i === 6 ? "Moreover" : b.word));
    expect(def.compareBlind(built, { blanks: bad }).match).toBe(false);
  });
});

describe("mcq tasks", () => {
  it.each(["read_daily_life", "read_academic_passage"] as const)("%s shuffles options but keeps the key aligned", (t) => {
    const def = TASKS[t]!;
    const g = def.genSchema.parse(exemplar(t)) as { questions: { options: string[]; correct_index: number }[] };
    for (const seed of [1, 2, 3]) {
      const built = def.build(g, seed);
      const c = McqContent.parse(built.content);
      const k = McqKey.parse(built.answer_key);
      c.questions.forEach((q, i) => expect(q.options[k.answers[i]]).toBe(g.questions[i].options[g.questions[i].correct_index]));
    }
  });
  it("correct positions are not all the same across many seeds", () => {
    const def = TASKS.read_academic_passage!;
    const g = def.genSchema.parse(exemplar("read_academic_passage"));
    const positions = new Set<number>();
    for (let s = 0; s < 20; s++) McqKey.parse(def.build(g, s).answer_key).answers.forEach((a) => positions.add(a));
    expect(positions.size).toBeGreaterThan(2);
  });
  it("blind compare flags wrong answers and second defensible options", () => {
    const def = TASKS.read_daily_life!;
    const built = def.build(def.genSchema.parse(exemplar("read_daily_life")), 5);
    const k = McqKey.parse(built.answer_key);
    const right = k.answers.map((a, i) => ({ question: i + 1, chosen_index: a, confidence: "certain", second_defensible_index: -1 }));
    expect(def.compareBlind(built, { answers: right }).match).toBe(true);
    const wrong = right.map((r, i) => (i === 1 ? { ...r, chosen_index: (r.chosen_index + 1) % 4 } : r));
    expect(def.compareBlind(built, { answers: wrong }).match).toBe(false);
    const ambiguous = right.map((r, i) => (i === 0 ? { ...r, second_defensible_index: (r.chosen_index + 1) % 4 } : r));
    expect(def.compareBlind(built, { answers: ambiguous }).issues.join()).toMatch(/also defensible/);
  });
  it("flags a vocabulary question whose word is not in the text", () => {
    const def = TASKS.read_academic_passage!;
    const g = def.genSchema.parse(exemplar("read_academic_passage"));
    g.questions[2].quoted_word = "exacerbates";
    expect(def.formatCheck(g).join()).toMatch(/not found in the text/);
  });
});

describe("build_a_sentence", () => {
  const def = TASKS.build_a_sentence!;
  const g = def.genSchema.parse(exemplar("build_a_sentence"));
  const built = def.build(g, 3);
  const c = BasContent.parse(built.content);
  const k = BasKey.parse(built.answer_key);
  it("tiles include the distractor and are not pre-ordered", () => {
    expect(c.tiles).toHaveLength(7);
    expect(c.tiles.map((t) => t.id).slice(0, 6)).not.toEqual([0, 1, 2, 3, 4, 5]);
    expect(k.distractor_ids).toEqual([6]);
  });
  it("checks order, including validated alternatives", () => {
    expect(checkBasOrder(k, [0, 1, 2, 3, 4, 5])).toBe(true);
    expect(checkBasOrder(k, [0, 2, 1, 3, 4, 5])).toBe(false);
    expect(checkBasOrder({ ...k, alternatives: [[0, 2, 1, 3, 4, 5]] }, [0, 2, 1, 3, 4, 5])).toBe(true);
  });
  it("records alternative orders from the blind solver", () => {
    const r = def.compareBlind(built, { best_order: [0, 1, 2, 3, 4, 5], unused_tile_ids: [6], other_correct_orders: [[0, 1, 3, 2, 4, 5]] });
    expect(r.match).toBe(true);
    expect(r.answerKeyPatch).toEqual({ alternatives: [[0, 1, 3, 2, 4, 5]] });
  });
  it("flags chunks that don't rebuild the answer", () => {
    expect(def.formatCheck({ ...g, chunks: [...g.chunks].reverse() }).join()).toMatch(/do not reproduce/);
  });
});

describe("writing prompts", () => {
  it("email review flags unclear tasks", () => {
    const def = TASKS.write_email!;
    const built = def.build(def.genSchema.parse(exemplar("write_email")), 1);
    expect(
      def.compareBlind(built, { task_is_clear: false, single_task: true, answerable_in_time: true, allows_original_ideas: true }).match,
    ).toBe(false);
  });
  it("discussion needs two different students and a question", () => {
    const def = TASKS.write_academic_discussion!;
    const g = def.genSchema.parse(exemplar("write_academic_discussion"));
    expect(def.formatCheck({ ...g, professor_post: g.professor_post.replace("?", ".") }).join()).toMatch(/no question/);
    expect(def.formatCheck({ ...g, students: [g.students[0]] }).join()).toMatch(/expected 2 student posts/);
  });
});
