import { describe, expect, it } from "vitest";
import { alignReference, combineSegments, interviewBand, parseAzureJson, repeatBand, repeatComposite, timing } from "./metrics";

const seg = (text: string, words: [string, number, number, string?][], s = [95, 93, 90.5, 100, 94]) =>
  parseAzureJson({
    DisplayText: text,
    Duration: 3e7,
    NBest: [
      {
        PronunciationAssessment: { AccuracyScore: s[0], FluencyScore: s[1], ProsodyScore: s[2], CompletenessScore: s[3], PronScore: s[4] },
        Words: words.map(([Word, off, dur, err]) => ({
          Word,
          Offset: off * 1e7,
          Duration: dur * 1e7,
          PronunciationAssessment: { AccuracyScore: 90, ErrorType: err ?? "None" },
        })),
      },
    ],
  });

describe("azure parsing", () => {
  it("reads scores, words and ticks", () => {
    const a = seg("Hello there.", [
      ["hello", 0.5, 0.4],
      ["there", 1, 0.3, "Mispronunciation"],
    ]);
    expect(a.scores).toEqual({ accuracy: 95, fluency: 93, prosody: 90.5, completeness: 100, pron: 94 });
    expect(a.words[1]).toMatchObject({ word: "there", error: "Mispronunciation", offsetSec: 1 });
    expect(a.durationSec).toBe(3);
  });
  it("combines segments weighted by words", () => {
    const a = seg(
      "One two three.",
      [
        ["one", 0, 0.3],
        ["two", 0.4, 0.3],
        ["three", 0.8, 0.3],
      ],
      [90, 90, 90, 100, 90],
    );
    const b = seg("Four.", [["four", 0, 0.3]], [50, 50, 50, 100, 50]);
    const c = combineSegments([a, b]);
    expect(c.text).toBe("One two three. Four.");
    expect(c.scores.accuracy).toBe(80);
  });
  it("timing: words per minute and long pauses", () => {
    const a = seg("x", [
      ["a", 0, 0.5],
      ["b", 0.5, 0.5],
      ["c", 3, 0.5],
      ["d", 3.5, 0.5],
    ]);
    expect(timing(a)).toEqual({ wpm: 60, longPauses: 1, speakingSec: 4 });
  });
});

describe("speaking bands", () => {
  const perfect = { accuracy: 100, fluency: 100, prosody: 100, completeness: 100, pron: 100 };
  it("Listen and Repeat: perfect → 6, silence → 1, missing sentences count as 0", () => {
    expect(repeatBand(Array(7).fill(perfect)).band).toBe(6);
    expect(repeatBand(Array(7).fill(null)).band).toBe(1);
    expect(repeatComposite(null)).toBe(0);
    const half = repeatBand([...Array(4).fill(perfect), ...Array(3).fill(null)]);
    expect(half.band).toBeLessThan(4);
  });
  it("Interview: content weighs most; slow, pausy speech lowers fluency", () => {
    const good = { scores: { accuracy: 92, fluency: 92, prosody: 90, completeness: 100, pron: 92 }, wpm: 140, longPauses: 0 };
    const r = interviewBand(Array(4).fill(good), 5);
    expect(r.components.pronunciation).toBe(5.5);
    expect(r.band).toBeGreaterThanOrEqual(5);
    const slow = interviewBand(Array(4).fill({ ...good, wpm: 70, longPauses: 4 }), 5);
    expect(slow.components.fluency).toBe(r.components.fluency - 0.5);
    expect(interviewBand(Array(4).fill(good), 1).band).toBe(2.5); // off-topic: capped at content + 1.5
    const silent = interviewBand([{ scores: null, wpm: 0, longPauses: 0 }, good, good, good], 5);
    expect(silent.components.pronunciation).toBeLessThan(r.components.pronunciation);
  });
});

describe("alignReference", () => {
  const w = (word: string, error = "None", accuracy = 90) => ({ word, accuracy, error: error as never, offsetSec: 0, durationSec: 0.3 });
  it("shows the reference with omissions and the recognised verdicts", () => {
    const out = alignReference("Please stay together as we walk.", [
      w("please"),
      w("together", "Mispronunciation", 40),
      w("we"),
      w("walk"),
    ]);
    expect(out.map((x) => [x.word, x.error])).toEqual([
      ["Please", "None"],
      ["stay", "Omission"],
      ["together", "Mispronunciation"],
      ["as", "Omission"],
      ["we", "None"],
      ["walk.", "None"],
    ]);
  });
  it("ignores extra words and nothing said → all omitted", () => {
    expect(alignReference("Welcome back", [w("um", "None"), w("welcome"), w("back")]).every((x) => x.error === "None")).toBe(true);
    expect(alignReference("Welcome back", []).every((x) => x.error === "Omission")).toBe(true);
  });
});
