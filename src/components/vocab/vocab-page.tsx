"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toDateString } from "@/lib/adaptive/srs";
import { CAMBRIDGE_URL, type WordEntry } from "@/lib/vocab/entry";
import { addToVocab, deleteVocab, listVocab, lookupWord, speak, type VocabRow } from "@/lib/vocab/client";
import { MODE_LABELS, masteryLabel, selectCards, type Scope, type VocabMode } from "@/lib/vocab/practice";
import { useProfile } from "@/lib/hooks/use-profile";
import { buttonClass, Card, CardTitle, PageHeader, inputClass } from "../ui";
import { PracticeRunner } from "./practice-runner";

const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: "due", label: "Due today", hint: "words scheduled for review" },
  { id: "recent", label: "Recently added", hint: "added in the last 7 days" },
  { id: "all", label: "All words", hint: "least known first" },
];

/** Vocabulary (plan §5.11): words saved from lookups, practised with spaced repetition — no AI involved. */
export function VocabPage() {
  const { profile } = useProfile();
  const [rows, setRows] = useState<VocabRow[] | null>(null);
  const [scope, setScope] = useState<Scope>("due");
  const [modeChoice, setMode] = useState<VocabMode | null>(null);
  const mode: VocabMode = modeChoice ?? profile?.vocab_mode ?? "mixed";
  const [size, setSize] = useState(20);
  const [session, setSession] = useState<VocabRow[] | null>(null);
  const [summary, setSummary] = useState<{ right: number; total: number } | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const reload = useCallback(() => listVocab().then(setRows).catch(() => setRows([])), []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const [today, setToday] = useState<Date | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the date is read in the browser (not while prerendering)
  useEffect(() => setToday(new Date()), []);
  const counts = useMemo(() => {
    const all = today ? (rows ?? []) : [];
    return {
      due: today ? selectCards(all, "due", today, 10_000).length : 0,
      recent: today ? selectCards(all, "recent", today, 10_000).length : 0,
      all: all.length,
      mastered: all.filter((r) => r.mastery >= 0.8).length,
    };
  }, [rows, today]);

  if (session)
    return (
      <>
        <PageHeader title="Vocabulary" subtitle={`${MODE_LABELS[mode]} · ${session.length} words`} />
        <PracticeRunner
          cards={session}
          deck={rows ?? []}
          mode={mode}
          onDone={(r) => {
            setSession(null);
            setSummary(r);
            void reload();
          }}
        />
        <button className="mt-3 text-sm text-muted hover:text-fg" onClick={() => (setSession(null), void reload())}>
          End session
        </button>
      </>
    );

  const shown = (rows ?? []).filter((r) => !q || r.term.includes(q.toLowerCase()) || (r.translation_ru ?? "").toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader title="Vocabulary" subtitle="Tap any word in an exercise or in History to look it up and add it here" />
      {summary && (
        <p className="mb-4 rounded-xl bg-good/10 px-4 py-2.5 text-sm">
          Session finished: {summary.right} of {summary.total} answers right. Each word&apos;s next review date was updated.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardTitle>Practise</CardTitle>
          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            {SCOPES.map((s) => (
              <button
                key={s.id}
                role="radio"
                aria-checked={scope === s.id}
                onClick={() => setScope(s.id)}
                className={`rounded-xl border px-3 py-2.5 text-left text-sm ${scope === s.id ? "border-accent bg-accent-soft" : "border-border hover:border-accent/50"}`}
              >
                <span className="block font-medium">
                  {s.label} <span className="tabular text-muted">· {counts[s.id]}</span>
                </span>
                <span className="text-xs text-muted">{s.hint}</span>
              </button>
            ))}
          </div>
          <div className="mb-4 flex flex-wrap gap-3">
            <label className="grid gap-1 text-sm">
              Mode
              <select className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as VocabMode)} aria-label="Practice mode">
                {(Object.keys(MODE_LABELS) as VocabMode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Words
              <select className={inputClass} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Words per session">
                {[10, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            className={buttonClass.primary}
            disabled={!counts[scope]}
            onClick={() => {
              setSummary(null);
              setSession(selectCards(rows ?? [], scope, new Date(), size));
            }}
          >
            {counts[scope] ? `Start · ${Math.min(size, counts[scope])} word${Math.min(size, counts[scope]) === 1 ? "" : "s"}` : scope === "due" ? "Nothing due today" : "No words yet"}
          </button>
          <p className="mt-2 text-xs text-muted">Your default mode is set in Settings. Practice uses no AI.</p>
        </Card>

        <AddWord onAdded={reload} />
      </div>

      <Card className="mt-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <CardTitle>
            Your words <span className="tabular font-normal text-muted">· {counts.all} · {counts.mastered} mastered</span>
          </CardTitle>
          <input className={`${inputClass} ml-auto w-48`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search words" />
        </div>
        {!rows ? (
          <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted">No words yet. Tap a word in any exercise to look it up, then “Add to Vocabulary”.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((r) => {
              const m = masteryLabel(r.mastery, r.correct + r.wrong > 0);
              const isOpen = open === r.id;
              return (
                <li key={r.id} className="py-2.5">
                  <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{r.term}</span> <span className="text-xs text-muted">{r.part_of_speech}</span>
                      <span className="block truncate text-sm text-muted">{r.translation_ru}</span>
                    </span>
                    <span className="hidden w-24 sm:block">
                      <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <span className="block h-full bg-accent" style={{ width: `${Math.round(r.mastery * 100)}%` }} />
                      </span>
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${m.tone}`}>{m.label}</span>
                  </button>
                  {isOpen && (
                    <div className="mt-2 space-y-1.5 rounded-xl bg-surface-2 p-3 text-sm">
                      <p>
                        <button className="mr-1" onClick={() => speak(r.term)} aria-label="Pronounce">
                          🔊
                        </button>
                        <span className="text-muted">{r.ipa}</span> — {r.definition}
                      </p>
                      {(r.examples ?? []).map((x, k) => (
                        <p key={k} className="italic text-muted">
                          “{x}”
                        </p>
                      ))}
                      {r.context && <p className="text-xs text-muted">Found in: “{r.context}”</p>}
                      <p className="text-xs text-muted">
                        Next review {today && r.srs_due.slice(0, 10) <= toDateString(today) ? "today" : r.srs_due.slice(0, 10)} · {r.correct} right, {r.wrong} wrong
                      </p>
                      <div className="flex gap-3 pt-1 text-xs">
                        <a className="text-accent hover:underline" href={CAMBRIDGE_URL(r.term)} target="_blank" rel="noreferrer">
                          Cambridge ↗
                        </a>
                        <button
                          className="text-muted hover:text-bad"
                          onClick={async () => {
                            await deleteVocab(r.id);
                            void reload();
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

function AddWord({ onAdded }: { onAdded: () => void }) {
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Card>
      <CardTitle>Add a word</CardTitle>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!term.trim()) return;
          setBusy(true);
          setMsg(null);
          const r = await lookupWord(term, "");
          setBusy(false);
          if (r.ok) setEntry(r.entry);
          else setMsg(r.message);
        }}
      >
        <input className={`${inputClass} flex-1`} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="e.g. albeit" aria-label="Word to add" />
        <button className={buttonClass.secondary} disabled={busy}>
          {busy ? "…" : "Look up"}
        </button>
      </form>
      {msg && <p className="mt-2 text-sm text-bad">{msg}</p>}
      {entry && (
        <div className="mt-3 space-y-1 text-sm">
          <p>
            <span className="font-semibold">{entry.headword}</span> <span className="text-xs text-muted">{entry.part_of_speech} · {entry.ipa}</span>
          </p>
          <p>{entry.definition}</p>
          <p className="font-medium">🇷🇺 {entry.translation_ru}</p>
          <button
            className={`${buttonClass.primary} mt-1 px-3 py-1.5 text-xs`}
            onClick={async () => {
              await addToVocab(entry, "", "manual");
              setEntry(null);
              setTerm("");
              setMsg("Added.");
              onAdded();
            }}
          >
            + Add to Vocabulary
          </button>
        </div>
      )}
    </Card>
  );
}
