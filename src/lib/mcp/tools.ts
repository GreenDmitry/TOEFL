import "server-only";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { SECTION_ORDER, TASK_SPECS, TASK_TYPES, type TaskType } from "@config/exam";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { categoryLabel } from "@/lib/practice/score";

/**
 * Read-only MCP tools for AI assistants (ChatGPT, Claude). Every query is
 * filtered by the owner id taken from the verified OAuth token — never from
 * tool arguments.
 */

type Ctx = { http?: { authInfo?: { extra?: Record<string, unknown> } } };
const ownerOf = (ctx: Ctx) => {
  const id = ctx.http?.authInfo?.extra?.ownerId;
  if (typeof id !== "string") throw new Error("Not authorised");
  return id;
};
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const label = (t: string | undefined) => (t && TASK_SPECS[t as TaskType]?.label) || t || "—";
const isoDay = (d: string) => d.slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

type Meta = { task_type?: string; level?: string; items?: number; correct?: number; total?: number; band?: number; focus?: string; retake_of?: string };
const result = (m: Meta) =>
  typeof m.band === "number" ? { band: Math.round(m.band * 10) / 10 } : m.total ? { correct: m.correct ?? 0, total: m.total, pct: Math.round(((m.correct ?? 0) / m.total) * 100) } : {};

/** Short, assistant-friendly view of one stored response (no audio/blobs). */
function summarizeResponse(r: {
  item: { task_type: string; cefr_level: string; content: unknown; answer_key: unknown } | null;
  user_answer: unknown;
  is_correct: boolean | null;
  scores: unknown;
  feedback: unknown;
  created_at: string;
}) {
  const c = (r.item?.content ?? {}) as Record<string, unknown>;
  const fb = (r.feedback ?? {}) as Record<string, unknown>;
  const task = r.item?.task_type ?? "";
  const base = { task: label(task), level: r.item?.cefr_level, at: r.created_at, correct: r.is_correct, scores: r.scores };
  if (TASK_SPECS[task as TaskType]?.section === "writing" && task !== "build_a_sentence")
    return {
      ...base,
      prompt: c.scenario ?? c.professor_post,
      response: (r.user_answer as { text?: string })?.text ?? r.user_answer,
      summary: fb.summary,
      improvements: fb.improvements,
      errors: fb.errors,
    };
  if (task === "take_an_interview")
    return {
      ...base,
      questions: (c.questions as { text: string }[] | undefined)?.map((q) => q.text),
      transcripts: (r.user_answer as { transcripts?: string[] })?.transcripts,
      overall: fb.overall_summary,
      per_answer: (fb.answers as { content_band: number; summary: string; improvements: string[] }[] | undefined)?.map((a) => ({
        content_band: a.content_band,
        summary: a.summary,
        improvements: a.improvements,
      })),
    };
  if (task === "listen_and_repeat")
    return { ...base, sentences: (c.sentences as { text: string }[] | undefined)?.map((s) => s.text), said: (r.user_answer as { said?: string[] })?.said };
  return {
    ...base,
    title: c.title,
    text: typeof c.text === "string" ? c.text.slice(0, 1500) : undefined,
    questions: (c.questions as { stem: string; options?: string[]; type?: string }[] | undefined)?.map((q) => ({ type: q.type, question: q.stem, options: q.options })),
    your_answer: r.user_answer,
    key: r.item?.answer_key,
  };
}

export function registerTools(server: McpServer) {
  server.registerTool(
    "get_overview",
    {
      title: "Study overview",
      description:
        "The learner's TOEFL iBT (2026 format) study overview: goal band and exam date, practice totals, recent accuracy/band per section and task type (last 30 days), top weak spots, vocabulary progress and AI spending this month. Start here.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    async (_args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      const db = supabaseAdmin();
      const since = daysAgo(30);
      const [{ data: profile }, { data: attempts }, { data: errors }, { data: vocab }, { data: usage }] = await Promise.all([
        db.from("profiles").select("target_band, exam_date, daily_minutes, feedback_lang").eq("id", owner).maybeSingle(),
        db.from("attempts").select("status, started_at, meta").eq("owner_id", owner).order("started_at", { ascending: false }).limit(2000),
        db.from("error_log").select("error_category, created_at").eq("owner_id", owner).gte("created_at", since).limit(5000),
        db.from("vocab").select("mastery, correct, wrong, srs_due").eq("owner_id", owner).limit(5000),
        db.from("usage_log").select("cost_usd, budget_scope, created_at").eq("owner_id", owner).gte("created_at", new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()),
      ]);
      const recent = (attempts ?? []).filter((a) => a.started_at >= since);
      const byTask: Record<string, { sessions: number; correct: number; total: number; bands: number[] }> = {};
      for (const a of recent) {
        const m = a.meta as Meta;
        if (!m.task_type) continue;
        const t = (byTask[m.task_type] ??= { sessions: 0, correct: 0, total: 0, bands: [] });
        t.sessions++;
        t.correct += m.correct ?? 0;
        t.total += m.total ?? 0;
        if (typeof m.band === "number") t.bands.push(m.band);
      }
      const tasks = Object.entries(byTask).map(([t, v]) => ({
        task: label(t),
        section: TASK_SPECS[t as TaskType]?.section,
        sessions: v.sessions,
        accuracy_pct: v.total ? Math.round((v.correct / v.total) * 100) : undefined,
        avg_band: v.bands.length ? Math.round((v.bands.reduce((s, b) => s + b, 0) / v.bands.length) * 10) / 10 : undefined,
      }));
      const weak = new Map<string, number>();
      for (const e of errors ?? []) weak.set(e.error_category, (weak.get(e.error_category) ?? 0) + 1);
      const today = new Date().toISOString().slice(0, 10);
      const v = vocab ?? [];
      return json({
        goal: { target_band: profile?.target_band, exam_date: profile?.exam_date, minutes_per_day: profile?.daily_minutes },
        days_to_exam: profile?.exam_date ? Math.ceil((new Date(profile.exam_date).getTime() - Date.now()) / 86_400_000) : null,
        totals: { sessions: attempts?.length ?? 0, completed: (attempts ?? []).filter((a) => a.status === "completed").length, sessions_last_30_days: recent.length },
        last_30_days_by_task: tasks.sort((a, b) => SECTION_ORDER.indexOf(a.section!) - SECTION_ORDER.indexOf(b.section!)),
        top_weak_spots_30_days: [...weak.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => ({ category: categoryLabel(c), mistakes: n })),
        vocabulary: {
          words: v.length,
          due_today: v.filter((w) => w.srs_due <= today).length,
          mastered: v.filter((w) => Number(w.mastery) >= 0.8).length,
          learning: v.filter((w) => w.correct + w.wrong > 0 && Number(w.mastery) < 0.55).length,
        },
        ai_spend_this_month_usd: Math.round((usage ?? []).reduce((s, u) => s + Number(u.cost_usd), 0) * 100) / 100,
        scale_note: "Bands are 1–6 in 0.5 steps (2026 TOEFL iBT scale); 5.5 ≈ C1.",
      });
    },
  );

  server.registerTool(
    "list_sessions",
    {
      title: "List practice sessions",
      description: "Practice sessions (newest first) with task type, level, result (correct/total or band) and status. Filter by date range and task type.",
      inputSchema: z.object({
        from: z.string().optional().describe("Start date YYYY-MM-DD"),
        to: z.string().optional().describe("End date YYYY-MM-DD (inclusive)"),
        task_type: z.enum(TASK_TYPES as unknown as [string, ...string[]]).optional(),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
      }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      let q = supabaseAdmin().from("attempts").select("id, mode, status, started_at, finished_at, meta").eq("owner_id", owner);
      if (args.from) q = q.gte("started_at", `${args.from}T00:00:00Z`);
      if (args.to) q = q.lte("started_at", `${args.to}T23:59:59Z`);
      if (args.task_type) q = q.contains("meta", { task_type: args.task_type });
      const { data } = await q.order("started_at", { ascending: false }).limit(args.limit ?? 50);
      return json(
        (data ?? []).map((a) => {
          const m = a.meta as Meta;
          return { id: a.id, date: isoDay(a.started_at), task: label(m.task_type), level: m.level, items: m.items, ...result(m), status: a.status, focus: m.focus, retake: !!m.retake_of };
        }),
      );
    },
  );

  server.registerTool(
    "get_session",
    {
      title: "Session details",
      description: "One practice session with every exercise: the task, the learner's answers, correctness, scores and feedback (writing/speaking corrections included).",
      inputSchema: z.object({ id: z.string().describe("Session id from list_sessions") }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      const db = supabaseAdmin();
      const { data: a } = await db.from("attempts").select("id, status, started_at, finished_at, meta").eq("owner_id", owner).eq("id", args.id).maybeSingle();
      if (!a) return { isError: true, content: [{ type: "text" as const, text: "Session not found." }] };
      const { data: rs } = await db
        .from("responses")
        .select("user_answer, is_correct, scores, feedback, created_at, item:items(task_type, cefr_level, content, answer_key)")
        .eq("owner_id", owner)
        .eq("attempt_id", a.id)
        .order("created_at");
      return json({
        id: a.id,
        date: a.started_at,
        status: a.status,
        ...result(a.meta as Meta),
        exercises: (rs ?? []).map((r) => summarizeResponse(r as unknown as Parameters<typeof summarizeResponse>[0])),
      });
    },
  );

  server.registerTool(
    "get_weak_spots",
    {
      title: "Weak spots",
      description: "Error categories from wrong answers (e.g. inference, collocations, verb tenses) with counts and recent examples, over the last N days.",
      inputSchema: z.object({ days: z.number().int().min(1).max(365).optional().describe("Default 30"), examples: z.number().int().min(0).max(5).optional() }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      const { data } = await supabaseAdmin()
        .from("error_log")
        .select("task_type, error_category, detail, created_at")
        .eq("owner_id", owner)
        .gte("created_at", daysAgo(args.days ?? 30))
        .order("created_at", { ascending: false })
        .limit(5000);
      const groups = new Map<string, { n: number; tasks: Set<string>; examples: unknown[] }>();
      for (const e of data ?? []) {
        const g = groups.get(e.error_category) ?? { n: 0, tasks: new Set<string>(), examples: [] };
        g.n++;
        g.tasks.add(label(e.task_type));
        if (g.examples.length < (args.examples ?? 2)) g.examples.push(e.detail);
        groups.set(e.error_category, g);
      }
      return json(
        [...groups.entries()]
          .sort((a, b) => b[1].n - a[1].n)
          .map(([c, g]) => ({ category: categoryLabel(c), code: c, mistakes: g.n, in_tasks: [...g.tasks], examples: g.examples })),
      );
    },
  );

  server.registerTool(
    "get_progress",
    {
      title: "Progress over time",
      description: "Week-by-week results per task type: sessions, accuracy % for objective tasks and average band for writing/speaking.",
      inputSchema: z.object({
        task_type: z.enum(TASK_TYPES as unknown as [string, ...string[]]).optional(),
        weeks: z.number().int().min(1).max(52).optional().describe("Default 12"),
      }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      let q = supabaseAdmin().from("attempts").select("started_at, meta").eq("owner_id", owner).gte("started_at", daysAgo(7 * (args.weeks ?? 12)));
      if (args.task_type) q = q.contains("meta", { task_type: args.task_type });
      const { data } = await q.limit(5000);
      const weekOf = (iso: string) => {
        const d = new Date(iso);
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        return d.toISOString().slice(0, 10);
      };
      const rows = new Map<string, { week: string; task: string; sessions: number; correct: number; total: number; bands: number[] }>();
      for (const a of data ?? []) {
        const m = a.meta as Meta;
        if (!m.task_type) continue;
        const k = `${weekOf(a.started_at)}|${m.task_type}`;
        const r = rows.get(k) ?? { week: weekOf(a.started_at), task: label(m.task_type), sessions: 0, correct: 0, total: 0, bands: [] };
        r.sessions++;
        r.correct += m.correct ?? 0;
        r.total += m.total ?? 0;
        if (typeof m.band === "number") r.bands.push(m.band);
        rows.set(k, r);
      }
      return json(
        [...rows.values()]
          .sort((a, b) => a.week.localeCompare(b.week) || a.task.localeCompare(b.task))
          .map((r) => ({
            week_starting: r.week,
            task: r.task,
            sessions: r.sessions,
            accuracy_pct: r.total ? Math.round((r.correct / r.total) * 100) : undefined,
            avg_band: r.bands.length ? Math.round((r.bands.reduce((s, b) => s + b, 0) / r.bands.length) * 10) / 10 : undefined,
          })),
      );
    },
  );

  server.registerTool(
    "get_vocabulary",
    {
      title: "Vocabulary",
      description: "Saved vocabulary words with Russian translation, definition, mastery (0–1), right/wrong counts and next review date.",
      inputSchema: z.object({
        filter: z.enum(["all", "due", "recent", "learning", "mastered"]).optional().describe("Default all"),
        limit: z.number().int().min(1).max(500).optional().describe("Default 100"),
      }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      let q = supabaseAdmin()
        .from("vocab")
        .select("term, part_of_speech, translation_ru, definition, mastery, correct, wrong, srs_due, created_at, context")
        .eq("owner_id", owner);
      const f = args.filter ?? "all";
      if (f === "due") q = q.lte("srs_due", new Date().toISOString().slice(0, 10));
      if (f === "recent") q = q.gte("created_at", daysAgo(7));
      if (f === "learning") q = q.lt("mastery", 0.55);
      if (f === "mastered") q = q.gte("mastery", 0.8);
      const { data } = await q.order("created_at", { ascending: false }).limit(args.limit ?? 100);
      return json(data ?? []);
    },
  );

  server.registerTool(
    "get_recent_feedback",
    {
      title: "Recent writing & speaking feedback",
      description: "The latest rated Writing (email, academic discussion) and Speaking (interview, listen-and-repeat) answers with bands, the learner's text/transcripts, corrections and improvement advice.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(30).optional().describe("Default 10") }),
      annotations: READ,
    },
    async (args, ctx) => {
      const owner = ownerOf(ctx as Ctx);
      const { data } = await supabaseAdmin()
        .from("responses")
        .select("user_answer, is_correct, scores, feedback, created_at, item:items!inner(task_type, cefr_level, content, answer_key)")
        .eq("owner_id", owner)
        .in("item.task_type", ["write_email", "write_academic_discussion", "take_an_interview", "listen_and_repeat"])
        .order("created_at", { ascending: false })
        .limit(args.limit ?? 10);
      return json((data ?? []).map((r) => summarizeResponse(r as unknown as Parameters<typeof summarizeResponse>[0])));
    },
  );
}
