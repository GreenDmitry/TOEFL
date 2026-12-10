import { z } from "zod";
import { countWords, rangeIssue } from "../text";
import type { AudioPlan, BuiltItem, TaskDefinition } from "../types";

/**
 * Speaking (2026 format). No answer key: the reviewer checks the prompt.
 * - Listen and Repeat: 7 sentences from one scene, each heard once and repeated; increasing length.
 * - Take an Interview: 4 questions on one topic, personal → abstract; 45 s per answer, no preparation.
 */

export type AudioClip = { path: string; duration_sec: number; voice: string; pause_after_sec: number };
const Audio = z.array(z.object({ path: z.string(), duration_sec: z.number(), voice: z.string(), pause_after_sec: z.number() })).optional();

const KINDS = ["student", "staff", "professor", "announcer", "interviewer", "narrator"] as const;

// ------------------------------------------------------------ Listen and Repeat
export const RepeatGen = z.object({
  title: z.string().describe("Short title of the scene, e.g. 'Museum tour: the fossil hall'"),
  scene: z.string().describe("One sentence for the test taker: who is speaking and where (shown on screen)"),
  speaker_role: z.string().describe("e.g. Tour guide, Librarian, Lab assistant"),
  speaker_kind: z.enum(KINDS),
  sentences: z
    .array(z.string())
    .describe("Exactly 7 sentences the speaker says in this scene, from short (about 5 words) to long (about 16–20 words)"),
});
type RepeatGen = z.infer<typeof RepeatGen>;

export const RepeatContent = z.object({
  title: z.string(),
  scene: z.string(),
  speaker_role: z.string(),
  speaker_kind: z.enum(KINDS),
  sentences: z.array(z.object({ id: z.number().int(), text: z.string() })),
  audio: Audio,
});
export type RepeatContent = z.infer<typeof RepeatContent>;

export const SpeakingReview = z.object({
  natural_spoken_english: z.boolean().describe("Sounds like natural speech in this situation"),
  matches_format: z.boolean().describe("Matches the task format and length rules"),
  single_coherent_scenario: z.boolean(),
  pronounceable_by_ear: z.boolean().describe("No digits, abbreviations, rare names or anything hard to catch by ear"),
});
type SpeakingReview = z.infer<typeof SpeakingReview>;

const reviewCompare = (_b: BuiltItem, r: SpeakingReview) => {
  const issues: string[] = [];
  if (!r.natural_spoken_english) issues.push("not natural spoken English");
  if (!r.matches_format) issues.push("does not match the task format");
  if (!r.single_coherent_scenario) issues.push("not one coherent scenario/topic");
  if (!r.pronounceable_by_ear) issues.push("hard to catch by ear");
  return { match: issues.length === 0, issues };
};

const SENTENCES = 7;

export const listenAndRepeat: TaskDefinition<RepeatGen, SpeakingReview> = {
  taskType: "listen_and_repeat",
  section: "speaking",
  genSchema: RepeatGen,
  blindSchema: SpeakingReview,
  objective: false,
  formatCheck(g) {
    const issues: string[] = [];
    if (g.sentences.length !== SENTENCES) issues.push(`expected exactly ${SENTENCES} sentences, got ${g.sentences.length}`);
    const wc = g.sentences.map(countWords);
    wc.forEach((n, i) => {
      if (i > 0 && n < wc[i - 1]) issues.push(`sentence ${i + 1} (${n} words) is shorter than sentence ${i} (${wc[i - 1]} words): lengths must increase`);
    });
    if (wc.length) {
      const a = rangeIssue("first sentence (words)", wc[0], 3, 8);
      if (a) issues.push(a);
      const b = rangeIssue("last sentence (words)", wc[wc.length - 1], 13, 24);
      if (b) issues.push(b);
    }
    g.sentences.forEach((s, i) => {
      if (/\d/.test(s)) issues.push(`sentence ${i + 1}: write numbers as words`);
      if ((s.match(/[.!?](\s|$)/g) ?? []).length > 1) issues.push(`sentence ${i + 1} must be ONE sentence`);
    });
    return issues;
  },
  build(g) {
    const content: RepeatContent = {
      title: g.title,
      scene: g.scene,
      speaker_role: g.speaker_role,
      speaker_kind: g.speaker_kind,
      sentences: g.sentences.map((text, id) => ({ id, text: text.trim() })),
    };
    return { content, answer_key: { sentences: g.sentences }, explanation: null, dedupText: `${g.title}\n${g.sentences.join("\n")}` };
  },
  blindView: (b) => {
    const c = b.content as RepeatContent;
    return {
      task: "Listen and Repeat: the test taker hears each sentence ONCE and repeats it exactly. 7 sentences, increasing length, one scene.",
      scene: c.scene,
      speaker: c.speaker_role,
      sentences: c.sentences.map((s) => ({ spoken_text: s.text, word_count: countWords(s.text) })),
    };
  },
  compareBlind: reviewCompare,
  audio: (b): AudioPlan => {
    const c = b.content as RepeatContent;
    return {
      speakers: [{ role: c.speaker_role, kind: c.speaker_kind }],
      segments: c.sentences.map((s) => ({ speaker: 0, text: s.text, pauseAfterSec: 0 })),
    };
  },
};

// ------------------------------------------------------------ Take an Interview
export const InterviewGen = z.object({
  title: z.string(),
  topic: z.string().describe("The interview topic in a few words"),
  interviewer_role: z.string().describe("e.g. 'a researcher studying how students use technology'"),
  intro: z.string().describe("One or two spoken sentences: who the interviewer is and what the interview is about (no question)"),
  questions: z
    .array(z.string())
    .describe("Exactly 4 spoken questions on the topic: 1–2 personal/experience, then opinion, then a broader/abstract one"),
  expectations: z.array(z.string()).describe("3–5 notes on what a strong 45-second answer would do (for feedback)"),
});
type InterviewGen = z.infer<typeof InterviewGen>;

export const InterviewContent = z.object({
  title: z.string(),
  topic: z.string(),
  interviewer_role: z.string(),
  intro: z.string(),
  questions: z.array(z.object({ id: z.number().int(), text: z.string() })),
  answer_sec: z.number().int(),
  audio: Audio,
});
export type InterviewContent = z.infer<typeof InterviewContent>;

export const INTERVIEW_ANSWER_SEC = 45;

export const takeAnInterview: TaskDefinition<InterviewGen, SpeakingReview> = {
  taskType: "take_an_interview",
  section: "speaking",
  genSchema: InterviewGen,
  blindSchema: SpeakingReview,
  objective: false,
  formatCheck(g) {
    const issues: string[] = [];
    if (g.questions.length !== 4) issues.push(`expected exactly 4 questions, got ${g.questions.length}`);
    g.questions.forEach((q, i) => {
      if (!q.includes("?")) issues.push(`question ${i + 1} must contain a question (a question mark)`);
      const r = rangeIssue(`question ${i + 1} (words)`, countWords(q), 6, 40);
      if (r) issues.push(r);
      if (/\d/.test(q)) issues.push(`question ${i + 1}: write numbers as words`);
    });
    const r = rangeIssue("intro (words)", countWords(g.intro), 8, 45);
    if (r) issues.push(r);
    if (/\?/.test(g.intro)) issues.push("the intro must not contain a question");
    return issues;
  },
  build(g) {
    const content: InterviewContent = {
      title: g.title,
      topic: g.topic,
      interviewer_role: g.interviewer_role,
      intro: g.intro.trim(),
      questions: g.questions.map((text, id) => ({ id, text: text.trim() })),
      answer_sec: INTERVIEW_ANSWER_SEC,
    };
    return {
      content,
      answer_key: null,
      explanation: { expectations: g.expectations },
      dedupText: `${g.title}\n${g.intro}\n${g.questions.join("\n")}`,
    };
  },
  blindView: (b) => {
    const c = b.content as InterviewContent;
    return {
      task: "Take an Interview: the test taker hears each question once and answers aloud for up to 45 seconds, with no preparation time.",
      interviewer: c.interviewer_role,
      intro: c.intro,
      questions: c.questions.map((q) => q.text),
    };
  },
  compareBlind: reviewCompare,
  // Clip 0 = intro + question 1; clips 1–3 = questions 2–4.
  audio: (b): AudioPlan => {
    const c = b.content as InterviewContent;
    return {
      speakers: [{ role: "Interviewer", kind: "interviewer" }],
      segments: c.questions.map((q, i) => ({ speaker: 0, text: i === 0 ? `${c.intro} ${q.text}` : q.text, pauseAfterSec: 0 })),
    };
  },
};
