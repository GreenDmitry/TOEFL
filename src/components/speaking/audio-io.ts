"use client";
import { AudioCtor } from "@/lib/speech/client";

/**
 * Audio I/O for speaking tasks: one AudioContext (created in a tap, iOS),
 * prompt playback, a short beep, and microphone recording with a level meter.
 */
export interface Recording {
  blob: Blob;
  mime: string;
  durationSec: number;
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

export class SpeakingAudio {
  ctx: AudioContext;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;

  constructor() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    // iOS: allow recording while playing, and play even with the silent switch on
    if (nav.audioSession) nav.audioSession.type = "play-and-record";
    this.ctx = new (AudioCtor())();
  }

  /** Asks for the microphone once per session. */
  async openMic(): Promise<void> {
    if (this.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record audio.");
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    src.connect(this.analyser);
  }

  /** 0–1 input level for the meter. */
  level(): number {
    if (!this.analyser) return 0;
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    return Math.min(1, Math.sqrt(sum / buf.length) * 4);
  }

  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.ctx.decodeAudioData(data.slice(0));
  }

  /** Plays a buffer; resolves when it ends (or when `signal` aborts). */
  async play(buffer: AudioBuffer, signal?: AbortSignal): Promise<void> {
    await this.ctx.resume();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);
    await new Promise<void>((resolve) => {
      src.onended = () => resolve();
      signal?.addEventListener("abort", () => {
        try {
          src.stop();
        } catch {}
        resolve();
      });
      src.start();
    });
  }

  /** The "start speaking now" tone. */
  async beep(): Promise<void> {
    await this.ctx.resume();
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, this.ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.25);
    o.connect(g).connect(this.ctx.destination);
    o.start();
    o.stop(this.ctx.currentTime + 0.27);
    await new Promise((r) => setTimeout(r, 300));
  }

  /**
   * Records until `maxSec` or until `stop()` is called on the returned handle.
   */
  record(maxSec: number): { done: Promise<Recording>; stop: () => void } {
    if (!this.stream) throw new Error("Microphone is not open.");
    const mime = MIME_CANDIDATES.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
    const mr = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    const t0 = performance.now();
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise<Recording>((resolve) => {
      mr.onstop = () =>
        resolve({
          blob: new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" }),
          mime: mr.mimeType || mime || "audio/webm",
          durationSec: (performance.now() - t0) / 1000,
        });
    });
    mr.start(250);
    const timer = setTimeout(() => mr.state !== "inactive" && mr.stop(), maxSec * 1000);
    return {
      done,
      stop: () => {
        clearTimeout(timer);
        if (mr.state !== "inactive") mr.stop();
      },
    };
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx.close();
  }
}

export const extFor = (mime: string) => (mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm");
