import { z } from "zod";
import { countWords, rangeIssue } from "../text";
import type { BuiltItem, TaskDefinition } from "../types";

/** Writing prompts have no answer key: the validator reviews the prompt instead of solving it. */
export const WritingReview = z.object({
  task_is_clear: z.boolean().describe("A test taker knows exactly what to write"),
  single_task: z.boolean(),
  answerable_in_time: z.boolean().describe("A strong writer can fully answer in the time limit"),
  allows_original_ideas: z.boolean().describe("Does not hand the test taker a ready-made answer"),
});
type WritingReview = z.infer<typeof WritingReview>;

const reviewCompare = (_b: BuiltItem, r: WritingReview) => {
  const issues: string[] = [];
  if (!r.task_is_clear) issues.push("task not clear");
  if (!r.single_task) issues.push("more than one task");
  if (!r.answerable_in_time) issues.push("not answerable in the time limit");
  if (!r.allows_original_ideas) issues.push("prompt gives away the answer");
  return { match: issues.length === 0, issues };
};

// ------------------------------------------------------------ Write an Email
const REGISTERS = ["formal", "semi_formal", "informal"] as const;

export const EmailGen = z.object({
  title: z.string(),
  scenario: z.string().describe("Situation in 2nd person, 40–100 words, realistic campus/work/daily-life context"),
  recipient_name: z.string(),
  recipient_role: z.string().describe('e.g. "your professor", "the housing office", "a friend from class"'),
  register: z.enum(REGISTERS),
  task_points: z.array(z.string()).describe("2 or 3 things the email must do, each starting with a verb"),
  expectations: z.array(z.string()).describe("3–5 notes on what a band-6 response would do (for feedback)"),
});
export const EmailContent = z.object({
  title: z.string(),
  scenario: z.string(),
  recipient_name: z.string(),
  recipient_role: z.string(),
  register: z.enum(REGISTERS),
  task_points: z.array(z.string()),
  time_limit_sec: z.number().int(),
});
export type EmailContent = z.infer<typeof EmailContent>;

export const writeEmail: TaskDefinition<z.infer<typeof EmailGen>, WritingReview> = {
  taskType: "write_email",
  section: "writing",
  genSchema: EmailGen,
  blindSchema: WritingReview,
  objective: false,
  formatCheck(g) {
    const issues: string[] = [];
    const r = rangeIssue("scenario length (words)", countWords(g.scenario), 35, 110);
    if (r) issues.push(r);
    const p = rangeIssue("number of task points", g.task_points.length, 2, 3);
    if (p) issues.push(p);
    return issues;
  },
  build(g) {
    const content: EmailContent = {
      title: g.title,
      scenario: g.scenario,
      recipient_name: g.recipient_name,
      recipient_role: g.recipient_role,
      register: g.register,
      task_points: g.task_points,
      time_limit_sec: 7 * 60,
    };
    return {
      content,
      answer_key: null,
      explanation: { expectations: g.expectations },
      dedupText: `${g.title}\n${g.scenario}\n${g.task_points.join("\n")}`,
    };
  },
  blindView: (b) => ({ task: "Write an email (about 7 minutes, ~100–150 words).", ...(b.content as object) }),
  compareBlind: reviewCompare,
};

// ------------------------------------------------------------ Academic Discussion
export const DiscussionGen = z.object({
  course: z.string().describe('University course name, e.g. "Environmental Policy"'),
  professor_name: z.string(),
  professor_post: z
    .string()
    .describe("Professor's post: brief context then ONE open question inviting opinions, 60–130 words"),
  students: z
    .array(z.object({ name: z.string(), post: z.string().describe("50–100 words, a clear position with one reason/example") }))
    .describe("Exactly 2 student posts that take DIFFERENT positions"),
  expectations: z.array(z.string()).describe("3–5 notes on what a band-6 contribution would do (for feedback)"),
});
export const DiscussionContent = z.object({
  course: z.string(),
  professor_name: z.string(),
  professor_post: z.string(),
  students: z.array(z.object({ name: z.string(), post: z.string() })),
  time_limit_sec: z.number().int(),
  recommended_words: z.number().int(),
});
export type DiscussionContent = z.infer<typeof DiscussionContent>;

export const writeAcademicDiscussion: TaskDefinition<z.infer<typeof DiscussionGen>, WritingReview> = {
  taskType: "write_academic_discussion",
  section: "writing",
  genSchema: DiscussionGen,
  blindSchema: WritingReview,
  objective: false,
  formatCheck(g) {
    const issues: string[] = [];
    const r = rangeIssue("professor post (words)", countWords(g.professor_post), 50, 140);
    if (r) issues.push(r);
    if (!g.professor_post.includes("?")) issues.push("professor post has no question");
    if (g.students.length !== 2) issues.push(`expected 2 student posts, got ${g.students.length}`);
    g.students.forEach((s, i) => {
      const x = rangeIssue(`student ${i + 1} post (words)`, countWords(s.post), 40, 110);
      if (x) issues.push(x);
    });
    if (g.students.length === 2 && g.students[0].name === g.students[1].name) issues.push("students share a name");
    return issues;
  },
  build(g) {
    const content: DiscussionContent = {
      course: g.course,
      professor_name: g.professor_name,
      professor_post: g.professor_post,
      students: g.students,
      time_limit_sec: 10 * 60,
      recommended_words: 100,
    };
    return {
      content,
      answer_key: null,
      explanation: { expectations: g.expectations },
      dedupText: `${g.course}\n${g.professor_post}`,
    };
  },
  blindView: (b) => ({ task: "Write a post for the academic discussion (10 minutes, 100+ words).", ...(b.content as object) }),
  compareBlind: reviewCompare,
};
