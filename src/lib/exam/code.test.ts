import { describe, expect, it } from "vitest";
import { backfillCodes, examKind, examTags, formatCode, nextSeq, type ExamShape } from "./code";

const slot = (section: ExamShape["structure"]["slots"][number]["section"], taskType: string) => ({ section, taskType: taskType as never });
const full: ExamShape = {
  scope: "full",
  difficulty: "adaptive",
  timed: true,
  structure: { slots: [slot("reading", "read_daily_life"), slot("listening", "listen_conversation"), slot("writing", "write_email"), slot("speaking", "take_an_interview")] },
};
const reading: ExamShape = { scope: "section", difficulty: "C1", timed: true, structure: { slots: [slot("reading", "complete_the_words"), slot("reading", "read_daily_life")] } };
const drill: ExamShape = { scope: "task_type", difficulty: "C2", timed: false, structure: { slots: [slot("reading", "read_daily_life")] }, options: { copy_of: "READ-001" } };
const diag: ExamShape = { ...full, scope: "custom", options: { diagnostic: true } };

describe("exam codes", () => {
  it("kind follows the content", () => {
    expect(examKind(full)).toBe("FULL");
    expect(examKind(reading)).toBe("READ");
    expect(examKind(drill)).toBe("READ");
    expect(examKind(diag)).toBe("DIAG");
    expect(examKind({ ...reading, scope: "custom", structure: { slots: [slot("reading", "read_daily_life"), slot("writing", "write_email")] } })).toBe("MIX");
  });
  it("numbers per kind, never reusing the highest", () => {
    expect(formatCode("FULL", 7)).toBe("FULL-007");
    expect(formatCode("READ", 1234)).toBe("READ-1234");
    const existing = [{ options: { code: "FULL-001", seq: 1 } }, { options: { code: "FULL-004", seq: 4 } }, { options: { code: "READ-002", seq: 2 } }, { options: null }];
    expect(nextSeq("FULL", existing)).toBe(5);
    expect(nextSeq("READ", existing)).toBe(3);
    expect(nextSeq("SPEAK", existing)).toBe(1);
  });
  it("backfills old exams in creation order after taken numbers", () => {
    const rows = [
      { ...reading, id: "c", created_at: "2026-12-03" },
      { ...full, id: "a", created_at: "2026-12-01", options: { code: "FULL-001", seq: 1 } },
      { ...full, id: "b", created_at: "2026-12-02" },
      { ...reading, id: "d", created_at: "2026-12-01" },
    ];
    expect(backfillCodes(rows)).toEqual([
      { id: "d", code: "READ-001", seq: 1 },
      { id: "b", code: "FULL-002", seq: 2 },
      { id: "c", code: "READ-002", seq: 2 },
    ]);
  });
  it("hashtags describe what the exam contains", () => {
    expect(examTags(full)).toEqual(["#full", "#reading", "#listening", "#writing", "#speaking", "#adaptive", "#timed"]);
    expect(examTags(reading)).toEqual(["#reading", "#c1", "#timed"]);
    expect(examTags(drill)).toEqual(["#reading", "#read-daily-life", "#c2", "#untimed", "#fresh-copy"]);
    expect(examTags(diag)[0]).toBe("#diagnostic");
  });
});
