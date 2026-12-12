import { describe, expect, it } from "vitest";
import { autoTarget, outcomeOf, replay, viewOf } from "./skill";

describe("skill estimates", () => {
  it("outcome: share correct, or band position", () => {
    expect(outcomeOf({ correct: 3, total: 4 })).toBe(0.75);
    expect(outcomeOf({ band: 6 })).toBe(1);
    expect(outcomeOf({ band: 3.5 })).toBe(0.5);
    expect(outcomeOf({})).toBeNull();
  });
  it("replay: strong results on C1 items lift the estimate above C1", () => {
    const ev = Array.from({ length: 20 }, () => ({ taskType: "read_daily_life" as const, difficulty: 0, scores: { correct: 3, total: 3 } }));
    const s = replay(ev).get("read_daily_life")!;
    expect(s.n).toBe(20);
    expect(s.ability).toBeGreaterThan(150);
    expect(viewOf(s)).toMatchObject({ level: "C2", calibrating: false });
  });
  it("weak results lower it; few answers = calibrating", () => {
    const ev = Array.from({ length: 3 }, () => ({ taskType: "write_email" as const, difficulty: 0, scores: { band: 2 } }));
    const s = replay(ev).get("write_email")!;
    expect(s.ability).toBeLessThan(0);
    expect(viewOf(s).calibrating).toBe(true);
  });
  it("auto target aims a little below the ability (~70 % success)", () => {
    const t = autoTarget({ ability: 200, uncertainty: 100, n: 30 });
    expect(t.difficulty).toBeLessThan(200);
    expect(t.difficulty).toBeGreaterThan(0);
    expect(autoTarget(undefined).level).toBe("B2");
  });
});
