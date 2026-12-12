"use client";
import { TASK_SPECS } from "@config/exam";
import { checkCtwAnswer, CtwContent, CtwExplanation, CtwKey } from "@/lib/bank/tasks/complete-the-words";
import { McqContent, McqExplanation, McqKey } from "@/lib/bank/tasks/mcq";
import { BasContent, BasExplanation, BasKey } from "@/lib/bank/tasks/build-a-sentence";
import { DiscussionContent, EmailContent } from "@/lib/bank/tasks/writing";
import type { ResponseRow } from "@/lib/practice/history";
import { WritingFeedback, type WritingScoreView } from "./writing-feedback";
import { ListeningContent } from "@/lib/bank/tasks/listening";
import { ListeningAudio } from "./listening-audio";
import { SpeakingReview } from "../speaking/review";

/** Read-only review of one past response: the task, your answer, the key and explanations (plan §5.8). */
export function ReviewItem({ r }: { r: ResponseRow }) {
  const t = r.item.task_type;
  return (
    <section className="rounded-xl border border-border bg-surface p-5" data-lookup={t}>
      <p className="mb-3 text-xs text-muted">
        {TASK_SPECS[t]?.label} · {r.item.cefr_level}
        {r.time_ms ? ` · ${Math.round(r.time_ms / 1000)} s` : ""}
      </p>
      {t === "complete_the_words" && <CtwReview r={r} />}
      {(t === "read_daily_life" || t === "read_academic_passage") && <McqReview r={r} />}
      {t === "build_a_sentence" && <BasReview r={r} />}
      {(t === "write_email" || t === "write_academic_discussion") && <WritingReview r={r} />}
      {r.item.section === "listening" && <ListeningReview r={r} />}
      {r.item.section === "speaking" && <SpeakingReview r={r} />}
    </section>
  );
}

function CtwReview({ r }: { r: ResponseRow }) {
  const c = CtwContent.parse(r.item.content);
  const k = CtwKey.parse(r.item.answer_key);
  const ex = CtwExplanation.safeParse(r.item.explanation);
  const given = ((r.user_answer as { blanks?: string[] })?.blanks ?? []) as string[];
  return (
    <>
      <p className="mb-3 font-medium">{c.title}</p>
      <p className="leading-loose">
        {c.segments.map((s, i) => {
          if (s.type === "text") return <span key={i}>{s.text}</span>;
          const ok = checkCtwAnswer(k.blanks[s.id], given[s.id] ?? "");
          return (
            <span key={i} className={`rounded px-0.5 ${ok ? "bg-good/15" : "bg-bad/15"}`}>
              {s.prefix}
              {ok ? (
                given[s.id]
              ) : (
                <>
                  <del className="text-bad">{given[s.id] || "∅"}</del>
                  <span className="text-good">{k.blanks[s.id].answer}</span>
                </>
              )}
            </span>
          );
        })}
      </p>
      {ex.success && (
        <ul className="mt-3 space-y-1 text-sm text-muted">
          {k.blanks.map((b, i) =>
            (given[i] ?? "").trim().toLowerCase() === b.answer.toLowerCase() ? null : (
              <li key={b.id}>
                <span className="font-medium text-fg">{b.word}</span> — {ex.data.blanks.find((x) => x.id === b.id)?.note}
              </li>
            ),
          )}
        </ul>
      )}
    </>
  );
}

function McqReview({ r }: { r: ResponseRow }) {
  const c = McqContent.parse(r.item.content);
  const k = McqKey.parse(r.item.answer_key);
  const ex = McqExplanation.safeParse(r.item.explanation);
  const given = ((r.user_answer as { answers?: (number | null)[] })?.answers ?? []) as (number | null)[];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div>
        <p className="mb-2 font-medium">{c.title}</p>
        <p className="whitespace-pre-line text-[15px] leading-relaxed">{c.text}</p>
      </div>
      <div className="space-y-4">
        {c.questions.map((q, qi) => (
          <div key={q.id}>
            <p className="mb-1.5 text-sm font-medium">
              {qi + 1}. {q.stem}
            </p>
            <ul className="space-y-1 text-sm">
              {q.options.map((o, oi) => (
                <li
                  key={oi}
                  className={`rounded-md px-2 py-1 ${
                    oi === k.answers[qi] ? "bg-good/15" : oi === given[qi] ? "bg-bad/15" : ""
                  }`}
                >
                  {oi === k.answers[qi] ? "✓ " : oi === given[qi] ? "✗ " : "  "}
                  {o}
                </li>
              ))}
            </ul>
            {ex.success && <p className="mt-1.5 text-xs text-muted">{ex.data.questions[qi]?.why_correct}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function BasReview({ r }: { r: ResponseRow }) {
  const c = BasContent.parse(r.item.content);
  const k = BasKey.parse(r.item.answer_key);
  const ex = BasExplanation.safeParse(r.item.explanation);
  const order = ((r.user_answer as { order?: number[] })?.order ?? []) as number[];
  const words = order.map((id) => c.tiles.find((t) => t.id === id)?.text ?? "").join(" ");
  const mine = words ? words[0].toUpperCase() + words.slice(1) + c.final_punct : "—";
  return (
    <div className="space-y-1.5 text-sm">
      <p>
        <span className="text-muted">{c.speaker_a}:</span> {c.context_line}
      </p>
      <p className={r.is_correct ? "text-good" : "text-bad"}>
        <span className="text-muted">You: </span>
        {mine}
      </p>
      {!r.is_correct && (
        <p>
          <span className="text-muted">Correct: </span>
          <span className="font-medium">{k.sentence}</span>
        </p>
      )}
      {ex.success && <p className="text-xs text-muted">Tests: {ex.data.focus}</p>}
    </div>
  );
}

function WritingReview({ r }: { r: ResponseRow }) {
  const isEmail = r.item.task_type === "write_email";
  const e = isEmail ? EmailContent.safeParse(r.item.content) : null;
  const d = !isEmail ? DiscussionContent.safeParse(r.item.content) : null;
  const text = (r.user_answer as { text?: string })?.text ?? "";
  const fb = r.feedback as WritingScoreView | null;
  return (
    <div className="space-y-4">
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Prompt</summary>
        <div className="mt-2 space-y-2">
          {e?.success && (
            <>
              <p>{e.data.scenario}</p>
              <ul className="list-disc pl-5">{e.data.task_points.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </>
          )}
          {d?.success && (
            <>
              <p>
                <span className="font-medium">{d.data.professor_name}:</span> {d.data.professor_post}
              </p>
              {d.data.students.map((s) => (
                <p key={s.name} className="text-muted">
                  <span className="font-medium">{s.name}:</span> {s.post}
                </p>
              ))}
            </>
          )}
        </div>
      </details>
      {fb ? (
        <WritingFeedback score={fb} original={text} />
      ) : (
        <p className="whitespace-pre-wrap text-[15px]">{text}</p>
      )}
    </div>
  );
}

function ListeningReview({ r }: { r: ResponseRow }) {
  const c = ListeningContent.parse(r.item.content);
  const k = McqKey.parse(r.item.answer_key);
  const ex = McqExplanation.safeParse(r.item.explanation);
  const given = ((r.user_answer as { answers?: (number | null)[] })?.answers ?? []) as (number | null)[];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-3">
        {c.audio?.length ? <ListeningAudio clips={c.audio} replay onEnded={() => {}} label="Play again" /> : null}
        <div className="space-y-1.5 text-[15px] leading-relaxed">
          {c.segments.map((s, i) => (
            <p key={i}>
              {c.speakers.length > 1 && <span className="font-medium text-sec-listening">{c.speakers[s.speaker]?.role}: </span>}
              {s.text}
            </p>
          ))}
        </div>
      </div>
      <div className="space-y-4">
        {c.questions.map((q, qi) => (
          <div key={q.id}>
            <p className="mb-1.5 text-sm font-medium">{c.questions.length > 1 ? `${qi + 1}. ` : ""}{q.stem}</p>
            <ul className="space-y-1 text-sm">
              {q.options.map((o, oi) => (
                <li key={oi} className={`rounded-md px-2 py-1 ${oi === k.answers[qi] ? "bg-good/15" : oi === given[qi] ? "bg-bad/15" : ""}`}>
                  {oi === k.answers[qi] ? "✓ " : oi === given[qi] ? "✗ " : "  "}
                  {o}
                </li>
              ))}
            </ul>
            {ex.success && <p className="mt-1.5 text-xs text-muted">{ex.data.questions[qi]?.why_correct}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
