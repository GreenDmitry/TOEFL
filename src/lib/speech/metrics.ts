import { INTERVIEW, LISTEN_REPEAT, mapPctToBand, weightedBand } from "@config/scoring";

/**
 * Azure pronunciation-assessment results → our scores (pure, no SDK).
 * Azure reports 0–100 per metric; bands use config/scoring.ts.
 */

export type WordError = "None" | "Omission" | "Insertion" | "Mispronunciation" | "UnexpectedBreak" | "MissingBreak" | "Monotone";

export interface AssessedWord {
  word: string;
  accuracy: number;
  error: WordError;
  offsetSec: number;
  durationSec: number;
}

export interface AzureScores {
  accuracy: number;
  fluency: number;
  prosody: number;
  completeness: number;
  pron: number;
}

export interface Assessment {
  text: string;
  scores: AzureScores;
  words: AssessedWord[];
  /** spoken audio length (s) */
  durationSec: number;
}

const TICKS = 1e7; // Azure offsets/durations are in 100-ns ticks

interface NBestJson {
  Display?: string;
  PronunciationAssessment?: Partial<Record<"AccuracyScore" | "FluencyScore" | "ProsodyScore" | "CompletenessScore" | "PronScore", number>>;
  Words?: {
    Word: string;
    Offset?: number;
    Duration?: number;
    PronunciationAssessment?: {
      AccuracyScore?: number;
      ErrorType?: string;
      Feedback?: { Prosody?: { Break?: { ErrorTypes?: string[] }; Intonation?: { ErrorTypes?: string[] } } };
    };
  }[];
}

/** One recognised segment (SpeechServiceResponse_JsonResult). */
export function parseAzureJson(json: { DisplayText?: string; Duration?: number; NBest?: NBestJson[] }): Assessment {
  const best = json.NBest?.[0] ?? {};
  const pa = best.PronunciationAssessment ?? {};
  const words: AssessedWord[] = (best.Words ?? []).map((w) => {
    const e = w.PronunciationAssessment?.ErrorType ?? "None";
    const prosodyErr = [
      ...(w.PronunciationAssessment?.Feedback?.Prosody?.Break?.ErrorTypes ?? []),
      ...(w.PronunciationAssessment?.Feedback?.Prosody?.Intonation?.ErrorTypes ?? []),
    ].find((x) => x !== "None");
    return {
      word: w.Word,
      accuracy: w.PronunciationAssessment?.AccuracyScore ?? 0,
      error: (e !== "None" ? e : (prosodyErr ?? "None")) as WordError,
      offsetSec: (w.Offset ?? 0) / TICKS,
      durationSec: (w.Duration ?? 0) / TICKS,
    };
  });
  return {
    text: json.DisplayText ?? best.Display ?? "",
    scores: {
      accuracy: pa.AccuracyScore ?? 0,
      fluency: pa.FluencyScore ?? 0,
      prosody: pa.ProsodyScore ?? 0,
      completeness: pa.CompletenessScore ?? 0,
      pron: pa.PronScore ?? 0,
    },
    words,
    durationSec: (json.Duration ?? 0) / TICKS,
  };
}

/** Continuous recognition yields several segments: join the text, weight scores by spoken words. */
export function combineSegments(segs: Assessment[]): Assessment {
  if (segs.length === 1) return segs[0];
  const weight = (s: Assessment) => Math.max(1, s.words.filter((w) => w.error !== "Insertion").length);
  const total = segs.reduce((n, s) => n + weight(s), 0);
  const avg = (k: keyof AzureScores) => (total ? segs.reduce((n, s) => n + s.scores[k] * weight(s), 0) / total : 0);
  return {
    text: segs
      .map((s) => s.text)
      .filter(Boolean)
      .join(" "),
    scores: {
      accuracy: avg("accuracy"),
      fluency: avg("fluency"),
      prosody: avg("prosody"),
      completeness: avg("completeness"),
      pron: avg("pron"),
    },
    words: segs.flatMap((s) => s.words),
    durationSec: segs.reduce((n, s) => n + s.durationSec, 0),
  };
}

/** Speech rate and long pauses (interview fluency feedback). */
export function timing(a: Assessment, longPauseSec = INTERVIEW.fluencyTargets.longPauseSec) {
  const spoken = a.words.filter((w) => w.error !== "Omission" && w.durationSec > 0);
  if (spoken.length < 2) return { wpm: 0, longPauses: 0, speakingSec: 0 };
  const start = spoken[0].offsetSec;
  const end = spoken[spoken.length - 1].offsetSec + spoken[spoken.length - 1].durationSec;
  let longPauses = 0;
  for (let i = 1; i < spoken.length; i++) {
    const gap = spoken[i].offsetSec - (spoken[i - 1].offsetSec + spoken[i - 1].durationSec);
    if (gap >= longPauseSec) longPauses++;
  }
  const speakingSec = Math.max(0.1, end - start);
  return { wpm: Math.round((spoken.length / speakingSec) * 60), longPauses, speakingSec: Math.round(speakingSec * 10) / 10 };
}

/** 0–100 Azure metric → band (same curve as Listen and Repeat). */
export const azureToBand = (score: number) => mapPctToBand(score / 100, LISTEN_REPEAT.table);

/** Listen and Repeat: per sentence composite (0–1). Nothing said → 0. */
export function repeatComposite(s: AzureScores | null): number {
  if (!s) return 0;
  const w = LISTEN_REPEAT.weights;
  return (w.accuracy * s.accuracy + w.completeness * s.completeness + w.fluency * s.fluency + w.prosody * s.prosody) / 100;
}

export function repeatBand(sentences: (AzureScores | null)[]): { band: number; pct: number } {
  const pct = sentences.length ? sentences.reduce((n, s) => n + repeatComposite(s), 0) / sentences.length : 0;
  return { band: mapPctToBand(pct, LISTEN_REPEAT.table), pct: Math.round(pct * 1000) / 1000 };
}

/**
 * Take an Interview: Azure delivery components + the content band from the rater.
 * Fluency is lowered half a band for very slow speech or many long pauses.
 */
export function interviewBand(answers: { scores: AzureScores | null; wpm: number; longPauses: number }[], contentBand: number) {
  const spoken = answers.filter((a) => a.scores);
  const mean = (k: keyof AzureScores) => (spoken.length ? spoken.reduce((n, a) => n + a.scores![k], 0) / answers.length : 0);
  const t = INTERVIEW.fluencyTargets;
  const slow = spoken.filter((a) => a.wpm > 0 && a.wpm < t.minWpm * 0.8).length;
  const pausy = spoken.filter((a) => a.longPauses > t.maxLongPauses).length;
  let fluency = azureToBand(mean("fluency"));
  if (slow + pausy >= Math.ceil(answers.length / 2)) fluency = Math.max(1, fluency - 0.5);
  const content = contentBand;
  const components = {
    pronunciation: azureToBand(mean("accuracy")),
    fluency,
    prosody: azureToBand(mean("prosody")),
    content,
  };
  // Fluent delivery cannot carry answers that do not address the questions.
  const band = Math.min(weightedBand(components, INTERVIEW.weights), content + 1.5);
  return { band, components };
}

const norm = (w: string) =>
  w
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9']/g, "");

/**
 * The reference sentence word by word, each matched to what was recognised
 * (longest common subsequence). Unmatched reference words are omissions —
 * Azure does not always report them in continuous mode.
 */
export function alignReference(reference: string, recognised: AssessedWord[]): AssessedWord[] {
  const ref = reference.split(/\s+/).filter(Boolean);
  const said = recognised.filter((w) => w.error !== "Insertion" && w.error !== "Omission");
  const a = ref.map(norm);
  const b = said.map((w) => norm(w.word));
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: AssessedWord[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (j < b.length && a[i] === b[j]) {
      out.push({ ...said[j], word: ref[i] });
      i++;
      j++;
    } else if (j < b.length && dp[i][j + 1] >= dp[i + 1][j]) j++;
    else {
      out.push({ word: ref[i], accuracy: 0, error: "Omission", offsetSec: 0, durationSec: 0 });
      i++;
    }
  }
  return out;
}
