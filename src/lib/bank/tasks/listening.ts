import { z } from "zod";
import { countWords, hashString, normalise, rangeIssue, shuffle } from "../text";
import type { AudioPlan, BuiltItem, TaskDefinition } from "../types";
import {
  buildQuestions,
  compareMcqBlind,
  McqBlind,
  McqExplanation,
  McqKey,
  mcqOptionIssues,
  McqQuestionGen,
  type McqContent,
} from "./mcq";

/**
 * Listening (2026 format). The validator solves from the transcript, exactly
 * as a listener would hear it; audio is recorded with TTS only after the item
 * passes validation (plan §4.1 step 3).
 */

export const LISTEN_QTYPES = ["main_idea", "detail", "inference", "speaker_purpose", "attitude"] as const;

const Segment = z.object({ speaker: z.number().int(), text: z.string() });
export const ListeningContent = z.object({
  title: z.string(),
  kind: z.enum(["choose_response", "conversation", "announcement", "academic_talk"]),
  context: z.string(),
  speakers: z.array(z.object({ role: z.string(), name: z.string() })),
  segments: z.array(Segment),
  questions: z.array(
    z.object({ id: z.number().int(), type: z.string(), stem: z.string(), quoted_word: z.string(), options: z.array(z.string()) }),
  ),
  /** filled after TTS: one clip per segment */
  audio: z
    .array(z.object({ path: z.string(), duration_sec: z.number(), voice: z.string(), pause_after_sec: z.number() }))
    .optional(),
});
export type ListeningContent = z.infer<typeof ListeningContent>;

export const transcript = (c: ListeningContent) =>
  c.segments.map((s) => `${c.speakers[s.speaker]?.role ?? "Speaker"}: ${s.text}`).join("\n");

function blindView(built: BuiltItem) {
  const c = built.content as ListeningContent;
  return {
    instructions:
      "You HEAR this audio once (you cannot see it). Answer as a listener: use only what is said. The questions are read after the audio ends. " +
      "Each entry in `audio` is one stretch of speech; `speaker` is metadata identifying the voice — it is NOT spoken.",
    ...(c.kind === "choose_response" ? {} : { context_shown_on_screen: c.context }),
    speakers: c.speakers.map((s, i) => ({ id: i, role: s.role, ...(s.name ? { name: s.name } : {}) })),
    audio: c.segments.map((s) => ({ speaker: s.speaker, says: s.text })),
    spoken_words: countWords(c.segments.map((s) => s.text).join(" ")),
    questions: c.questions.map((q, i) => ({ number: i + 1, question: q.stem, options: q.options.map((o, j) => ({ index: j, text: o })) })),
  };
}

const compare = (built: BuiltItem, blind: McqBlind) => compareMcqBlind((built.answer_key as McqKey).answers, blind);

function questionTypeIssues(types: string[], allowed: readonly string[]) {
  return types.filter((t) => !allowed.includes(t)).map((t) => `unknown question type ${t}`);
}

/** Text that contains a visual-only cue (URLs, emails, long digit strings) is hard to understand by ear. */
function earIssues(text: string): string[] {
  const issues: string[] = [];
  if (/https?:\/\/|www\.|@[a-z]/i.test(text)) issues.push("script contains a URL or email address (not listenable)");
  if (/\d{5,}/.test(text)) issues.push("script contains a long number that must be read, not heard");
  if (/[()[\]{}*#_]/.test(text)) issues.push("script contains symbols/brackets that a speaker would not say");
  return issues;
}

// ------------------------------------------------------------ Listen and Choose a Response
export const ChooseGen = z.object({
  speaker_role: z.string().describe('Who speaks, e.g. "Classmate", "Professor", "Roommate", "Librarian"'),
  context: z.string().describe("One short line setting the scene, shown on screen (e.g. 'Two classmates after a lecture.')"),
  line: z.string().describe("What the speaker says: ONE natural spoken utterance, 6–25 words"),
  options: z.array(z.string()).describe("Exactly 4 written replies; exactly one is the most appropriate response"),
  correct_index: z.number().int(),
  function: z
    .enum(["request", "suggestion", "offer", "invitation", "complaint", "indirect_answer", "idiom", "clarification", "apology", "opinion"])
    .describe("Pragmatic function being tested"),
  explanation: z.string(),
  distractor_notes: z.array(z.string()).describe("For each WRONG option, in order, why it does not fit"),
});
type ChooseGen = z.infer<typeof ChooseGen>;

export const listenChooseResponse: TaskDefinition<ChooseGen, McqBlind> = {
  taskType: "listen_choose_response",
  section: "listening",
  genSchema: ChooseGen,
  blindSchema: McqBlind,
  objective: true,
  formatCheck(g) {
    const issues: string[] = [];
    const r = rangeIssue("spoken line (words)", countWords(g.line), 5, 28);
    if (r) issues.push(r);
    issues.push(
      ...mcqOptionIssues([
        { type: "pragmatics", stem: g.line, quoted_word: "", options: g.options, correct_index: g.correct_index, explanation: g.explanation, distractor_notes: g.distractor_notes },
      ]),
      ...earIssues(g.line),
    );
    if (g.options.some((o) => normalise(o).includes(normalise(g.line).slice(0, 25))))
      issues.push("an option repeats the spoken line (surface cue)");
    return issues;
  },
  build(g, seed) {
    const order = shuffle([0, 1, 2, 3], seed + hashString(g.line));
    const wrong = new Map<number, string>();
    let w = 0;
    g.options.forEach((_, j) => j !== g.correct_index && wrong.set(j, g.distractor_notes[w++] ?? ""));
    const content: ListeningContent = {
      title: g.context,
      kind: "choose_response",
      context: g.context,
      speakers: [{ role: g.speaker_role, name: "" }],
      segments: [{ speaker: 0, text: g.line }],
      questions: [{ id: 0, type: "pragmatics", stem: "Choose the best response.", quoted_word: "", options: order.map((j) => g.options[j]) }],
    };
    return {
      content,
      answer_key: { answers: [order.indexOf(g.correct_index)] } satisfies McqKey,
      explanation: {
        questions: [{ id: 0, why_correct: g.explanation, why_wrong: order.map((j) => (j === g.correct_index ? "" : (wrong.get(j) ?? ""))) }],
        function: g.function,
      },
      dedupText: `${g.speaker_role}: ${g.line}`,
    };
  },
  blindView,
  compareBlind: compare,
  audio: (b) => {
    const c = b.content as ListeningContent;
    return { speakers: [{ role: c.speakers[0].role, kind: kindOf(c.speakers[0].role) }], segments: [{ speaker: 0, text: c.segments[0].text, pauseAfterSec: 0 }] };
  },
};

function kindOf(role: string): AudioPlan["speakers"][number]["kind"] {
  const r = role.toLowerCase();
  if (/professor|lecturer|instructor|dr\b/.test(r)) return "professor";
  if (/announc|coordinator|office|staff|librarian|advisor|director|manager|officer/.test(r)) return "staff";
  return "student";
}

// ------------------------------------------------------------ shared builder for longer listening items
interface LongGenBase {
  title: string;
  context: string;
  questions: z.infer<ReturnType<typeof McqQuestionGen>>[];
}

function buildLong(
  g: LongGenBase,
  seed: number,
  kind: ListeningContent["kind"],
  speakers: ListeningContent["speakers"],
  segments: ListeningContent["segments"],
): BuiltItem {
  const { questions, answers, expl } = buildQuestions(g.questions, seed);
  const content: ListeningContent = {
    title: g.title,
    kind,
    context: g.context,
    speakers,
    segments,
    questions: questions as McqContent["questions"],
  };
  return {
    content,
    answer_key: { answers } satisfies McqKey,
    explanation: { questions: expl } satisfies McqExplanation,
    dedupText: `${g.title}\n${segments.map((s) => s.text).join(" ")}`,
  };
}

function longChecks(g: LongGenBase, script: string, words: [number, number], qcount: [number, number], minTypes: number) {
  const issues: string[] = [];
  const r = rangeIssue("script length (words)", countWords(script), words[0], words[1]);
  if (r) issues.push(r);
  const q = rangeIssue("number of questions", g.questions.length, qcount[0], qcount[1]);
  if (q) issues.push(q);
  issues.push(...mcqOptionIssues(g.questions), ...questionTypeIssues(g.questions.map((x) => x.type), LISTEN_QTYPES), ...earIssues(script));
  if (new Set(g.questions.map((x) => x.type)).size < minTypes) issues.push(`questions should cover at least ${minTypes} types`);
  return issues;
}

// ------------------------------------------------------------ Conversation
export const ConversationGen = z.object({
  title: z.string(),
  context: z.string().describe("One line shown on screen: who is talking and where (e.g. 'A student talks to a librarian.')"),
  speakers: z
    .array(z.object({ role: z.string().describe("e.g. Student, Librarian, Roommate"), name: z.string().describe("first name") }))
    .describe("Exactly 2 speakers"),
  turns: z.array(z.object({ speaker: z.number().int().describe("0 or 1"), text: z.string() })).describe("6–16 turns, alternating naturally"),
  questions: z.array(McqQuestionGen(LISTEN_QTYPES)).describe("2 or 3 questions"),
});
type ConversationGen = z.infer<typeof ConversationGen>;

export const listenConversation: TaskDefinition<ConversationGen, McqBlind> = {
  taskType: "listen_conversation",
  section: "listening",
  genSchema: ConversationGen,
  blindSchema: McqBlind,
  objective: true,
  formatCheck(g) {
    const issues = longChecks(g, g.turns.map((t) => t.text).join(" "), [110, 240], [2, 3], 2);
    if (g.speakers.length !== 2) issues.push(`expected 2 speakers, got ${g.speakers.length}`);
    const t = rangeIssue("number of turns", g.turns.length, 6, 16);
    if (t) issues.push(t);
    if (g.turns.some((x) => x.speaker !== 0 && x.speaker !== 1)) issues.push("turn speaker must be 0 or 1");
    if (new Set(g.turns.map((x) => x.speaker)).size < 2) issues.push("both speakers must talk");
    if (g.speakers.length === 2 && normalise(g.speakers[0].role) === normalise(g.speakers[1].role) && g.speakers[0].name === g.speakers[1].name)
      issues.push("speakers are indistinguishable");
    return issues;
  },
  build: (g, seed) =>
    buildLong(g, seed, "conversation", g.speakers, g.turns.map((t) => ({ speaker: t.speaker, text: t.text }))),
  trim: { min: 2, keepFirst: false },
  blindView,
  compareBlind: compare,
  audio: (b) => {
    const c = b.content as ListeningContent;
    return {
      speakers: c.speakers.map((s) => ({ role: s.role, kind: kindOf(s.role) })),
      segments: c.segments.map((s, i) => ({ speaker: s.speaker, text: s.text, pauseAfterSec: i === c.segments.length - 1 ? 0 : 0.35 })),
    };
  },
};

// ------------------------------------------------------------ Announcement
export const AnnouncementGen = z.object({
  title: z.string(),
  context: z.string().describe("One line shown on screen, e.g. 'Listen to an announcement at the start of a biology class.'"),
  speaker_role: z.string().describe("e.g. Professor, Student union representative, Library staff"),
  paragraphs: z.array(z.string()).describe("The announcement as 1–3 short spoken paragraphs, 70–150 words in total"),
  questions: z.array(McqQuestionGen(LISTEN_QTYPES)).describe("2 or 3 questions"),
});
type AnnouncementGen = z.infer<typeof AnnouncementGen>;

export const listenAnnouncement: TaskDefinition<AnnouncementGen, McqBlind> = {
  taskType: "listen_announcement",
  section: "listening",
  genSchema: AnnouncementGen,
  blindSchema: McqBlind,
  objective: true,
  formatCheck: (g) => longChecks(g, g.paragraphs.join(" "), [65, 160], [2, 3], 2),
  build: (g, seed) =>
    buildLong(g, seed, "announcement", [{ role: g.speaker_role, name: "" }], g.paragraphs.map((p) => ({ speaker: 0, text: p }))),
  trim: { min: 2, keepFirst: false },
  blindView,
  compareBlind: compare,
  audio: (b) => {
    const c = b.content as ListeningContent;
    return {
      speakers: [{ role: c.speakers[0].role, kind: kindOf(c.speakers[0].role) === "student" ? "announcer" : kindOf(c.speakers[0].role) }],
      segments: c.segments.map((s, i) => ({ speaker: 0, text: s.text, pauseAfterSec: i === c.segments.length - 1 ? 0 : 0.6 })),
    };
  },
};

/** "Professor: So today…" → "So today…": a label would be read aloud by text-to-speech. */
export const stripLabel = (p: string) => p.replace(/^\s*(?:\(?(?:the\s+)?(?:professor|lecturer|instructor|dr\.?\s+[A-Z][a-z]+)\)?)\s*:\s*/i, "");

// ------------------------------------------------------------ Academic Talk
export const TalkGen = z.object({
  title: z.string(),
  context: z.string().describe("One line shown on screen, e.g. 'Listen to part of a lecture in an astronomy class.'"),
  course: z.string(),
  paragraphs: z.array(z.string()).describe("The talk as 3–5 spoken paragraphs, 200–330 words in total (about 1.5–2.5 minutes)"),
  questions: z.array(McqQuestionGen(LISTEN_QTYPES)).describe("3 to 5 questions, the first about the main topic"),
});
type TalkGen = z.infer<typeof TalkGen>;

export const listenAcademicTalk: TaskDefinition<TalkGen, McqBlind> = {
  taskType: "listen_academic_talk",
  section: "listening",
  genSchema: TalkGen,
  blindSchema: McqBlind,
  objective: true,
  formatCheck(g) {
    const issues = longChecks(g, g.paragraphs.join(" "), [190, 340], [3, 5], 3);
    if (g.questions[0] && g.questions[0].type !== "main_idea") issues.push("the first question must be main_idea");
    return issues;
  },
  build: (g, seed) =>
    buildLong(g, seed, "academic_talk", [{ role: "Professor", name: "" }], g.paragraphs.map((p) => ({ speaker: 0, text: stripLabel(p) }))),
  trim: { min: 3, keepFirst: true },
  blindView,
  compareBlind: compare,
  audio: (b) => {
    const c = b.content as ListeningContent;
    return {
      speakers: [{ role: "Professor", kind: "professor" }],
      segments: c.segments.map((s, i) => ({ speaker: 0, text: s.text, pauseAfterSec: i === c.segments.length - 1 ? 0 : 0.7 })),
    };
  },
};

