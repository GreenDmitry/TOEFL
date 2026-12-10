"use client";
import { combineSegments, parseAzureJson, type Assessment } from "./metrics";

/**
 * Browser side of speaking assessment (plan §4.2): the server issues a
 * 10-minute Azure token; the recording is converted to 16 kHz mono PCM and
 * sent to Azure Pronunciation Assessment with the Speech SDK. The subscription
 * key never reaches the browser.
 */

let cached: { token: string; region: string; until: number } | null = null;

export class SpeechUnavailable extends Error {}

export async function speechToken(): Promise<{ token: string; region: string }> {
  if (cached && cached.until > Date.now()) return cached;
  const res = await fetch("/api/azure/token", { method: "POST" });
  if (res.status === 503) throw new SpeechUnavailable("Azure Speech is not configured on the server.");
  if (!res.ok) throw new SpeechUnavailable(`Could not get a speech token (${res.status}).`);
  const j = (await res.json()) as { token: string; region: string; expiresInSec: number };
  cached = { token: j.token, region: j.region, until: Date.now() + (j.expiresInSec - 60) * 1000 };
  return cached;
}

type Ctx = typeof AudioContext;
export const AudioCtor = (): Ctx => window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctx }).webkitAudioContext!;

/** Any recorded blob (webm/opus, mp4/aac, wav) → 16 kHz mono 16-bit PCM. */
export async function toPcm16k(blob: Blob): Promise<Int16Array> {
  const Ctor = AudioCtor();
  const ctx = new Ctor();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * 16000));
    const off = new OfflineAudioContext(1, frames, 16000);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const out = (await off.startRendering()).getChannelData(0);
    const pcm = new Int16Array(out.length);
    for (let i = 0; i < out.length; i++) pcm[i] = Math.max(-1, Math.min(1, out[i])) * 0x7fff;
    return pcm;
  } finally {
    void ctx.close();
  }
}

/** Test hook (e2e): window.__speechMock(reference) replaces the Azure call. */
type Mock = (reference: string | null, seconds: number) => Assessment | Promise<Assessment>;

/**
 * Pronunciation assessment of one recording. With `reference` (Listen and
 * Repeat) Azure scores against the sentence; without it (interview) the
 * assessment is unscripted. Continuous recognition handles answers longer
 * than one utterance.
 */
export async function assess(blob: Blob, reference: string | null): Promise<Assessment> {
  const pcm = await toPcm16k(blob);
  const seconds = pcm.length / 16000;
  const mock = (window as unknown as { __speechMock?: Mock }).__speechMock;
  if (mock) return mock(reference, seconds);

  const { token, region } = await speechToken();
  const sdk = await import("microsoft-cognitiveservices-speech-sdk");
  const cfg = sdk.SpeechConfig.fromAuthorizationToken(token, region);
  cfg.speechRecognitionLanguage = "en-US";
  cfg.outputFormat = sdk.OutputFormat.Detailed;
  // don't cut an answer at a short thinking pause
  cfg.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, "1500");

  const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
  push.write(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer);
  push.close();

  const rec = new sdk.SpeechRecognizer(cfg, sdk.AudioConfig.fromStreamInput(push));
  const pa = new sdk.PronunciationAssessmentConfig(
    reference ?? "",
    sdk.PronunciationAssessmentGradingSystem.HundredMark,
    sdk.PronunciationAssessmentGranularity.Word,
    !!reference, // miscue (omissions/insertions) only makes sense against a reference
  );
  pa.enableProsodyAssessment = true;
  pa.applyTo(rec);

  const segments: Assessment[] = [];
  await new Promise<void>((resolve, reject) => {
    rec.recognized = (_s, e) => {
      if (e.result.reason !== sdk.ResultReason.RecognizedSpeech) return;
      const json = e.result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult);
      if (json) segments.push(parseAzureJson(JSON.parse(json)));
    };
    rec.canceled = (_s, e) => {
      if (e.reason === sdk.CancellationReason.Error) reject(new Error(`Azure: ${e.errorDetails}`));
      else resolve(); // end of stream
    };
    rec.sessionStopped = () => resolve();
    rec.startContinuousRecognitionAsync(undefined, (err) => reject(new Error(String(err))));
  }).finally(
    () =>
      new Promise<void>((done) =>
        rec.stopContinuousRecognitionAsync(
          () => (rec.close(), done()),
          () => (rec.close(), done()),
        ),
      ),
  );

  if (!segments.length)
    return { text: "", scores: { accuracy: 0, fluency: 0, prosody: 0, completeness: 0, pron: 0 }, words: [], durationSec: seconds };
  const all = combineSegments(segments);
  return { ...all, durationSec: Math.max(all.durationSec, 0) };
}

/** Logs Azure audio minutes against the daily budget (the browser talks to Azure directly). */
export async function logSpeechUsage(seconds: number, route: string) {
  await fetch("/api/speaking/usage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds: Math.round(seconds * 10) / 10, route }),
  }).catch(() => {});
}
