import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { mp3Info } from "./mp3";

describe("mp3Info", () => {
  it("measures a real TTS clip (~19 words ≈ 6–8 s)", () => {
    const info = mp3Info(new Uint8Array(readFileSync("test-fixtures/tts-sample.mp3")));
    expect(info.frames).toBeGreaterThan(100);
    expect(info.durationSec).toBeGreaterThan(4);
    expect(info.durationSec).toBeLessThan(10);
    expect([22050, 24000, 44100, 48000]).toContain(info.sampleRate);
  });
  it("returns 0 for non-audio bytes", () => expect(mp3Info(new Uint8Array([1, 2, 3, 4, 5])).durationSec).toBe(0));
});
