import { describe, expect, it } from "vitest";
import type { VocabRow } from "./client";
import { applyAnswer, buildExercise, checkTyped, gapped, masteryLabel, masteryOf, selectCards } from "./practice";
import { normTerm, partialEntry, sentenceAround } from "./entry";

const card = (term: string, ru: string, extra: Partial<VocabRow> = {}): VocabRow => ({
  id: term,
  term,
  definition: `meaning of ${term}`,
  example: null,
  part_of_speech: "verb",
  ipa: "",
  translation_ru: ru,
  examples: [`They tried to ${term} the problem quickly.`],
  context: null,
  source: null,
  srs_due: "2026-12-12",
  srs_interval: 0,
  srs_ease: 2.5,
  reps: 0,
  correct: 0,
  wrong: 0,
  mastery: 0,
  last_reviewed_at: null,
  created_at: "2026-12-12T10:00:00Z",
  ...extra,
});
const seq = (xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

describe("vocabulary practice", () => {
  const deck = [card("mitigate", "смягчать, уменьшать"), card("address", "решать"), card("albeit", "хотя"), card("assess", "оценивать")];
  it("EN → RU: 4 options, the right one among them", () => {
    const ex = buildExercise(deck[0], "en_ru", deck, seq([0.1, 0.5, 0.9, 0.3]));
    expect(ex.kind).toBe("choose_ru");
    if (ex.kind !== "choose_ru") return;
    expect(ex.options).toHaveLength(4);
    expect(ex.options[ex.answer]).toBe("смягчать");
  });
  it("EN → RU falls back to recall when the deck is too small", () => {
    expect(buildExercise(deck[0], "en_ru", deck.slice(0, 2)).kind).toBe("type_en");
  });
  it("RU → EN and meaning → word give a gapped example as a hint", () => {
    const ex = buildExercise(deck[1], "ru_en", deck);
    expect(ex).toMatchObject({ kind: "type_en", prompt: "решать", hint: "They tried to _____ the problem quickly." });
    expect(buildExercise(deck[1], "definition", deck).kind).toBe("type_from_definition");
  });
  it("gaps inflected forms", () => expect(gapped("The effects were mitigated by trees.", "mitigate")).toBe("The effects were _____ by trees."));
  it("typed answers: exact, small typo, wrong", () => {
    expect(checkTyped(" Mitigate ", "mitigate")).toBe("correct");
    expect(checkTyped("mitigte", "mitigate")).toBe("typo");
    expect(checkTyped("mediate", "mitigate")).toBe("wrong");
    expect(checkTyped("ad", "as")).toBe("wrong");
  });
  it("mastery grows with good answers and drops after a lapse", () => {
    let c = deck[0];
    const day = new Date(2026, 11, 12);
    for (const g of ["good", "good", "good", "easy"] as const) c = { ...c, ...applyAnswer(c, g, day) };
    expect(c.mastery).toBeGreaterThan(0.55);
    expect(masteryLabel(c.mastery, true).label).toMatch(/Known|Mastered/);
    const lapsed = { ...c, ...applyAnswer(c, "again", day) };
    expect(lapsed.mastery).toBeLessThan(c.mastery);
    expect(lapsed.srs_interval).toBe(1);
    expect(masteryOf({ srs_interval: 0, correct: 0, wrong: 0, reps: 0 })).toBe(0);
  });
  it("selects due, recent and all", () => {
    const today = new Date("2026-12-12T12:00:00");
    const old = card("old", "старый", { created_at: "2026-11-01T00:00:00Z", srs_due: "2026-12-30", mastery: 0.9 });
    expect(selectCards([...deck, old], "due", today).map((c) => c.term)).not.toContain("old");
    expect(selectCards([...deck, old], "recent", today)).toHaveLength(4);
    expect(selectCards([...deck, old], "all", today).at(-1)!.term).toBe("old");
  });
  it("lookup helpers", () => {
    expect(normTerm("“Mitigated,”")).toBe("mitigated");
    const t = "Cities are warm. Trees can mitigate heat in summer. Roofs help too.";
    expect(sentenceAround(t, t.indexOf("mitigate"))).toBe("Trees can mitigate heat in summer.");
  });
});

describe("streamed lookup", () => {
  it("shows completed fields while the rest is still arriving", () => {
    const t = '{"headword":"mitigate","translation_ru":"смягчать","part_of_speech":"verb","ipa":"/ˈmɪt';
    expect(partialEntry(t)).toEqual({ headword: "mitigate", translation_ru: "смягчать", part_of_speech: "verb" });
    const t2 = t + 'ɪɡeɪt/","definition":"to make \\"less\\" bad","in_context":"","examples":["One.","Two."],"collocations":["mitigate ri';
    expect(partialEntry(t2)).toMatchObject({ ipa: "/ˈmɪtɪɡeɪt/", definition: 'to make "less" bad', examples: ["One.", "Two."] });
    expect(partialEntry(t2).collocations).toBeUndefined();
  });
});
