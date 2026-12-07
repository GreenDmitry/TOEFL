/**
 * Minimal MPEG audio frame scanner: duration and stream parameters of an MP3
 * (TTS output), without decoding. Used to store clip durations and to cost
 * audio. Handles ID3v2 tags and MPEG-1/2/2.5 Layer III.
 */
const BITRATES: Record<string, number[]> = {
  // [version][layer III] kbps by index
  "1": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE_RATES: Record<string, number[]> = {
  "1": [44100, 48000, 32000],
  "2": [22050, 24000, 16000],
  "2.5": [11025, 12000, 8000],
};

export interface Mp3Info {
  durationSec: number;
  sampleRate: number;
  frames: number;
  channels: 1 | 2;
}

export function mp3Info(buf: Uint8Array): Mp3Info {
  let i = 0;
  // skip ID3v2 tag(s)
  while (buf.length - i > 10 && buf[i] === 0x49 && buf[i + 1] === 0x44 && buf[i + 2] === 0x33) {
    const size = ((buf[i + 6] & 0x7f) << 21) | ((buf[i + 7] & 0x7f) << 14) | ((buf[i + 8] & 0x7f) << 7) | (buf[i + 9] & 0x7f);
    i += 10 + size;
  }
  let frames = 0;
  let samples = 0;
  let sampleRate = 0;
  let channels: 1 | 2 = 1;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) {
      i++;
      continue;
    }
    const verBits = (buf[i + 1] >> 3) & 0x3;
    const layerBits = (buf[i + 1] >> 1) & 0x3;
    const brIdx = (buf[i + 2] >> 4) & 0xf;
    const srIdx = (buf[i + 2] >> 2) & 0x3;
    const pad = (buf[i + 2] >> 1) & 0x1;
    const chMode = (buf[i + 3] >> 6) & 0x3;
    if (verBits === 1 || layerBits !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) {
      i++;
      continue; // not a Layer III frame header
    }
    const version = verBits === 3 ? "1" : verBits === 2 ? "2" : "2.5";
    const kbps = BITRATES[version === "1" ? "1" : "2"][brIdx];
    const sr = SAMPLE_RATES[version][srIdx];
    const spf = version === "1" ? 1152 : 576;
    const len = Math.floor(((spf / 8) * kbps * 1000) / sr) + pad;
    if (len < 4) {
      i++;
      continue;
    }
    frames++;
    samples += spf;
    sampleRate = sr;
    channels = chMode === 3 ? 1 : 2;
    i += len;
  }
  return { durationSec: sampleRate ? samples / sampleRate : 0, sampleRate, frames, channels };
}
