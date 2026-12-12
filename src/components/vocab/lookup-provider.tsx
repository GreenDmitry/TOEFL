"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CAMBRIDGE_URL, normTerm, sentenceAround, type WordEntry } from "@/lib/vocab/entry";
import { addToVocab, findVocab, lookupWord, speak } from "@/lib/vocab/client";
import { buttonClass } from "../ui";

/**
 * Tap (or click) any word inside an element marked `data-lookup` to see its
 * meaning in that sentence, with "Add to Vocabulary". Controls (buttons,
 * inputs, links, answer options) never trigger it. Exams don't mark their
 * content, so the dictionary is unavailable there.
 */
interface Hit {
  word: string;
  context: string;
  source: string | null;
  x: number;
  y: number;
}

const WORD_CHAR = /[A-Za-z'’-]/;
const BLOCKED = "button, a, input, textarea, select, label, [role=radio], [role=button], [role=checkbox], [contenteditable], [data-no-lookup]";

function wordAtPoint(x: number, y: number): { word: string; text: string; index: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) {
      node = p.offsetNode;
      offset = p.offset;
    }
  } else if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? "";
  let s = offset;
  let e = offset;
  while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
  while (e < text.length && WORD_CHAR.test(text[e])) e++;
  const word = text.slice(s, e).replace(/^['’-]+|['’-]+$/g, "");
  if (word.length < 2 || !/[A-Za-z]/.test(word)) return null;
  // the sentence comes from the whole lookup container, not just this text node
  const container = (node.parentElement?.closest("[data-lookup]") as HTMLElement | null) ?? node.parentElement;
  const full = container?.innerText ?? text;
  const at = full.indexOf(text.slice(Math.max(0, s - 20), e + 20));
  return { word, text: full, index: at >= 0 ? at + Math.min(20, s) : 0 };
}

export function LookupProvider({ children }: { children: ReactNode }) {
  const [hit, setHit] = useState<Hit | null>(null);
  const path = usePathname();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const zone = target?.closest<HTMLElement>("[data-lookup]");
      if (!zone || target?.closest(BLOCKED)) return;
      if (window.getSelection()?.toString().trim()) return; // the user is selecting text
      const w = wordAtPoint(e.clientX, e.clientY);
      if (!w) return;
      setHit({ word: w.word, context: sentenceAround(w.text, w.index), source: zone.dataset.lookup || null, x: e.clientX, y: e.clientY });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the card when the page changes
  useEffect(() => setHit(null), [path]);

  return (
    <>
      {children}
      {hit && <LookupCard key={`${hit.word}|${hit.context}`} hit={hit} onClose={() => setHit(null)} />}
    </>
  );
}

function LookupCard({ hit, onClose }: { hit: Hit; onClose: () => void }) {
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<"no" | "saving" | "yes">("no");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    lookupWord(hit.word, hit.context).then(async (r) => {
      if (!alive) return;
      if (!r.ok) return setError(r.message);
      setEntry(r.entry);
      if (await findVocab(r.entry.headword)) setSaved("yes");
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", onKey);
    // let the opening click finish first
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown), 0);
    return () => {
      alive = false;
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [hit, onClose]);

  // near the word on desktop, bottom sheet on phones
  const wide = typeof window !== "undefined" && window.innerWidth >= 640;
  const style = wide
    ? { left: Math.min(hit.x - 20, window.innerWidth - 400), top: hit.y + 260 > window.innerHeight ? Math.max(16, hit.y - 290) : hit.y + 18 }
    : undefined;

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`Dictionary: ${hit.word}`}
      data-no-lookup
      style={style}
      className={`shadow-card fixed z-50 border border-border bg-surface p-4 text-sm ${
        wide ? "w-96 rounded-2xl" : "pb-safe inset-x-0 bottom-0 rounded-t-3xl"
      }`}
    >
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold leading-tight">
            {entry?.headword ?? hit.word}
            {entry && <span className="ml-2 text-xs font-normal text-muted">{entry.part_of_speech}</span>}
          </p>
          {entry && (
            <p className="text-xs text-muted">
              {entry.ipa} · {entry.level}
            </p>
          )}
        </div>
        {entry && (
          <button className="rounded-lg px-2 py-1 text-muted hover:text-fg" onClick={() => speak(entry.headword)} aria-label="Pronounce">
            🔊
          </button>
        )}
        <button className="rounded-lg px-2 py-1 text-muted hover:text-fg" onClick={onClose} aria-label="Close dictionary">
          ✕
        </button>
      </div>
      {!entry && !error && <div className="h-24 animate-pulse rounded-xl bg-surface-2" />}
      {error && <p className="text-bad">{error}</p>}
      {entry && (
        <div className="space-y-2">
          <p>{entry.definition}</p>
          {entry.in_context && <p className="text-xs text-muted">{entry.in_context}</p>}
          <p className="font-medium">🇷🇺 {entry.translation_ru}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
            {entry.examples.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
          {entry.collocations.length > 0 && <p className="text-xs text-muted">Collocations: {entry.collocations.join(" · ")}</p>}
          <div className="flex items-center gap-3 pt-1">
            <button
              className={`${buttonClass.primary} px-3 py-1.5 text-xs`}
              disabled={saved !== "no"}
              onClick={async () => {
                setSaved("saving");
                try {
                  await addToVocab(entry, hit.context, hit.source);
                  setSaved("yes");
                } catch {
                  setSaved("no");
                  setError("Could not save the word.");
                }
              }}
            >
              {saved === "yes" ? "✓ In your vocabulary" : saved === "saving" ? "Saving…" : "+ Add to Vocabulary"}
            </button>
            <a href={CAMBRIDGE_URL(entry.headword)} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">
              Cambridge ↗
            </a>
          </div>
        </div>
      )}
      <p className="sr-only">{normTerm(hit.word)}</p>
    </div>
  );
}
