import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { TASKS } from "./tasks";
import { ListeningContent } from "./tasks/listening";
import { McqKey } from "./tasks/mcq";
import { toStrictJsonSchema } from "./json-schema";
import { countWords } from "./text";

const LISTENING = ["listen_choose_response", "listen_conversation", "listen_announcement", "listen_academic_talk"] as const;
const exemplar = (t: string) => JSON.parse(readFileSync(path.join(process.cwd(), "prompts", t, "exemplar.json"), "utf8"));

describe.each(LISTENING)("%s", (t) => {
  const def = TASKS[t]!;
  const g = def.genSchema.parse(exemplar(t));
  const built = def.build(g, 11);
  const c = ListeningContent.parse(built.content);
  const k = McqKey.parse(built.answer_key);

  it("exemplar passes the format checks", () => expect(def.formatCheck(g)).toEqual([]));
  it("strict JSON schema builds", () => expect(toStrictJsonSchema(def.genSchema)).toBeTruthy());
  it("questions have 4 options and a key each", () => {
    expect(c.questions.length).toBe(k.answers.length);
    c.questions.forEach((q) => expect(q.options).toHaveLength(4));
  });
  it("blind view is a transcript without the key", () => {
    const v = def.blindView(built) as { audio: { says: string }[] };
    expect(v.audio.map((a) => a.says).join(" ").length).toBeGreaterThan(10);
    expect(JSON.stringify(v)).not.toContain("correct_index");
  });
  it("has an audio plan covering every segment", () => {
    const plan = def.audio!(built);
    expect(plan.segments).toHaveLength(c.segments.length);
    expect(plan.speakers.length).toBe(c.speakers.length);
  });
});

describe("listening specifics", () => {
  it("conversation uses two speakers", () => {
    const def = TASKS.listen_conversation!;
    const plan = def.audio!(def.build(def.genSchema.parse(exemplar("listen_conversation")), 1));
    expect(new Set(plan.segments.map((s) => s.speaker)).size).toBe(2);
  });
  it("academic talk is short (old-format lectures were 500–800 words)", () => {
    const g = exemplar("listen_academic_talk");
    const w = countWords(g.paragraphs.join(" "));
    expect(w).toBeGreaterThanOrEqual(190);
    expect(w).toBeLessThanOrEqual(340);
  });
  it("flags unlistenable scripts", () => {
    const def = TASKS.listen_announcement!;
    const g = def.genSchema.parse(exemplar("listen_announcement"));
    g.paragraphs[0] += " Register at www.example.edu/trip or call 5551234567.";
    expect(def.formatCheck(g).join()).toMatch(/URL|long number/);
  });
  it("blind compare catches a wrong pick", () => {
    const def = TASKS.listen_choose_response!;
    const built = def.build(def.genSchema.parse(exemplar("listen_choose_response")), 3);
    const key = McqKey.parse(built.answer_key).answers[0];
    const blind = { answers: [{ question: 1, chosen_index: (key + 1) % 4, confidence: "certain", second_defensible_index: -1 }] };
    expect(def.compareBlind(built, blind).match).toBe(false);
  });
});
