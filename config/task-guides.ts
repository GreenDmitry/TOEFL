import type { TaskType } from "./exam";

/**
 * "About this task" notes shown (collapsed) above every exercise. Our own
 * wording, describing the 2026 format and practical strategy.
 */
export interface TaskGuide {
  what: string;
  scoring: string;
  tips: string[];
}

export const TASK_GUIDES: Record<TaskType, TaskGuide> = {
  complete_the_words: {
    what: "A short academic paragraph. The first sentence is complete; after it, the second half of every second word is missing (10 words). Type the missing letters — each underscore is one letter.",
    scoring: "One point per word. Only the exact word counts (any capitalisation).",
    tips: [
      "Read the whole paragraph first: the meaning of the next sentence often decides the word.",
      "Check grammar around the gap: plural -s, verb tense, adjective vs adverb (-ly).",
      "Count the gaps: the number of underscores tells you the exact length.",
      "Small function words (the, of, and, which) are common — don't overthink them.",
    ],
  },
  read_daily_life: {
    what: "A short everyday text — a notice, email, schedule, menu, social post or form — followed by 2–3 multiple-choice questions.",
    scoring: "One point per correct answer.",
    tips: [
      "Look at the type of text and its purpose first (who wrote it, to whom, why).",
      "Details like dates, prices and conditions ('only if', 'unless') are favourite targets.",
      "Wrong options often repeat words from the text but change the meaning.",
    ],
  },
  read_academic_passage: {
    what: "An academic passage of about 200 words on a university topic, followed by about 5 multiple-choice questions (main idea, details, inference, vocabulary, the author's purpose).",
    scoring: "One point per correct answer.",
    tips: [
      "Skim first for the main idea of each paragraph, then answer.",
      "For inference questions, choose what the text strongly suggests — not what is merely possible.",
      "For 'why does the author mention…' questions, look at what the sentence does in the paragraph.",
      "Eliminate options that are too broad, too narrow, or contradict the text.",
    ],
  },
  listen_choose_response: {
    what: "You hear one line from a person in a campus or everyday situation, once. Choose the most natural reply from four written options.",
    scoring: "One point per correct answer.",
    tips: [
      "Listen for the function, not just the words: is it a request, a complaint, an offer, an invitation?",
      "Idioms are common ('I'm swamped' = I'm very busy).",
      "Replies that repeat words from the line are often traps.",
    ],
  },
  listen_conversation: {
    what: "A short conversation between two people (e.g. a student and a staff member), heard once, followed by 2–3 questions.",
    scoring: "One point per correct answer.",
    tips: [
      "Focus on the problem and how it gets solved.",
      "Notice changes of plan ('actually…', 'in that case…') — answers often depend on them.",
      "Note who says what: the questions may ask about one speaker's attitude.",
    ],
  },
  listen_announcement: {
    what: "A campus announcement or instructions from one speaker, heard once, followed by 2–3 questions.",
    scoring: "One point per correct answer.",
    tips: [
      "Catch the purpose in the first sentences: what is being announced and for whom.",
      "Listen for what listeners must DO, and any conditions or deadlines.",
    ],
  },
  listen_academic_talk: {
    what: "A short lecture-style talk (about 1–2 minutes), heard once, followed by about 4 questions.",
    scoring: "One point per correct answer.",
    tips: [
      "Note the topic and how the talk is organised (examples, comparison, cause and effect).",
      "Examples are there to support a point — remember the point, not only the example.",
      "Signal words ('however', 'the key thing is', 'let's look at') mark important ideas.",
    ],
  },
  build_a_sentence: {
    what: "Someone says something in a short exchange. Put the word tiles in order to build a correct, natural reply. One tile may be extra.",
    scoring: "One point for a fully correct sentence.",
    tips: [
      "Find the subject and the main verb first, then attach the rest.",
      "Questions inside sentences keep statement word order ('Do you know where the library IS?').",
      "Check auxiliaries and tense with the time words given.",
    ],
  },
  write_email: {
    what: "Write an email for a situation (to a professor, an office, a friend) that covers 2–3 required points. About 7 minutes; aim for 100–150 words.",
    scoring: "Band 1–6 for how well you complete the task, organisation, language accuracy and range, and the right tone (formal or informal).",
    tips: [
      "Cover every required point — missing one costs the most.",
      "Match the register: polite and indirect for a professor or an office ('Would it be possible…').",
      "Use a clear opening, one short paragraph per point, and a closing line.",
    ],
  },
  write_academic_discussion: {
    what: "A professor asks a question in an online class discussion and two students reply. Add your own contribution in about 10 minutes (100+ words).",
    scoring: "Band 1–6 for relevance, development, organisation and language.",
    tips: [
      "State your opinion in the first sentence.",
      "Add a NEW reason or example — don't just repeat the students.",
      "You can briefly agree or disagree with one student, then develop your own point.",
    ],
  },
  listen_and_repeat: {
    what: "You hear 7 sentences from one situation, each only once, and repeat each one exactly after the tone. The sentences get longer.",
    scoring: "Band from how accurately and completely you repeat each sentence, plus fluency and intonation.",
    tips: [
      "Listen to the whole sentence before speaking; repeat it in meaning chunks.",
      "Copy the speaker's rhythm and stress, not only the words.",
      "If you lose a word, keep going — a complete sentence with one slip beats stopping.",
    ],
  },
  take_an_interview: {
    what: "An interviewer asks you 4 questions on one topic, from personal to more general. You answer each for up to 45 seconds, with no preparation time.",
    scoring: "Band from content and language (AI-rated from the transcript) plus pronunciation, fluency and intonation (speech engine).",
    tips: [
      "Answer directly in your first sentence, then give a reason and a concrete example.",
      "Use linking words (first of all, for example, that's why).",
      "Keep talking for most of the 45 seconds; finish with a one-line conclusion.",
    ],
  },
};
