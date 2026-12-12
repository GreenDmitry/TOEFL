"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CAMBRIDGE_URL, normTerm, sentenceAround, type WordEntry } from "@/lib/vocab/entry";
import { addToVocab, findVocab, lookupWord, prefetchAudio, speak } from "@/lib/vocab/client";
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

function wordAtPoint(x: number, y: number): { word: string; text: string; index: number; range: Range } | null {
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
  while (s < e && /['’-]/.test(text[s])) s++;
  while (e > s && /['’-]/.test(text[e - 1])) e--;
  const word = text.slice(s, e);
  if (word.length < 2 || !/[A-Za-z]/.test(word)) return null;
  const range = document.createRange();
  range.setStart(node, s);
  range.setEnd(node, e);
  // the caret API snaps to the nearest text: accept only a pointer that is really on the word
  const onWord = Array.from(range.getClientRects()).some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 2 && y <= r.bottom + 2);
  if (!onWord) return null;
  // the sentence comes from the whole lookup container, not just this text node
  const container = (node.parentElement?.closest("[data-lookup]") as HTMLElement | null) ?? node.parentElement;
  const full = container?.innerText ?? text;
  const at = full.indexOf(text.slice(Math.max(0, s - 20), e + 20));
  return { word, text: full, index: at >= 0 ? at + Math.min(20, s) : 0, range };
}

type HighlightRegistry = { set: (name: string, h: unknown) => void; delete: (name: string) => void };
const registry = () => (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights;
/** Marks the looked-up word (CSS Custom Highlight API; silently skipped where unsupported). */
function highlight(range: Range | null, name: "lookup-word" | "lookup-hover" = "lookup-word") {
  const reg = registry();
  const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!reg || !H) return;
  if (range) reg.set(name, new H(range));
  else reg.delete(name);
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
      highlight(w.range);
      setHit({ word: w.word, context: sentenceAround(w.text, w.index), source: zone.dataset.lookup || null, x: e.clientX, y: e.clientY });
    };
    // Hovering a word marks it (mouse and trackpad only; touch screens just tap).
    let frame = 0;
    let lastKey = "";
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = e.target as HTMLElement | null;
        const ok = target?.closest("[data-lookup]") && !target.closest(BLOCKED);
        const w = ok ? wordAtPoint(e.clientX, e.clientY) : null;
        const key = w ? `${w.word}@${w.range.getBoundingClientRect().left}` : "";
        if (key === lastKey) return;
        lastKey = key;
        highlight(w?.range ?? null, "lookup-hover");
      });
    };
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    document.addEventListener("click", onClick);
    if (fine) document.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("click", onClick);
      document.removeEventListener("mousemove", onMove);
      highlight(null, "lookup-hover");
    };
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the card when the page changes
  useEffect(() => setHit(null), [path]);
  useEffect(() => {
    if (!hit) highlight(null);
  }, [hit]);

  return (
    <>
      {children}
      {hit && <LookupCard key={`${hit.word}|${hit.context}`} hit={hit} onClose={() => setHit(null)} />}
    </>
  );
}

function LookupCard({ hit, onClose }: { hit: Hit; onClose: () => void }) {
  const [entry, setEntry] = useState<WordEntry | null>(null);
  const [partial, setPartial] = useState<Partial<WordEntry>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<"no" | "saving" | "yes">("no");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    lookupWord(hit.word, hit.context, (p) => alive && setPartial(p)).then(async (r) => {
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

  const v: Partial<WordEntry> = entry ?? partial;
  const headword = v.headword;
  // get the pronunciation ready while the user reads the card
  useEffect(() => {
    if (headword) prefetchAudio(headword);
  }, [headword]);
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
            {v.headword ?? hit.word}
            {v.part_of_speech && <span className="ml-2 text-xs font-normal text-muted">{v.part_of_speech}</span>}
          </p>
          {v.ipa && (
            <p className="text-xs text-muted">
              {v.ipa}
              {v.level ? ` · ${v.level}` : ""}
            </p>
          )}
        </div>
        <button className="rounded-lg px-2 py-1 text-muted hover:text-fg" onClick={() => speak(v.headword ?? hit.word)} aria-label="Pronounce">
          🔊
        </button>
        <button className="rounded-lg px-2 py-1 text-muted hover:text-fg" onClick={onClose} aria-label="Close dictionary">
          ✕
        </button>
      </div>
      {error && <p className="text-bad">{error}</p>}
      {!error && (
        <div className="space-y-2">
          {v.translation_ru ? <p className="font-medium">🇷🇺 {v.translation_ru}</p> : <div className="h-5 w-40 animate-pulse rounded bg-surface-2" />}
          {v.definition ? <p>{v.definition}</p> : <div className="h-10 animate-pulse rounded bg-surface-2" />}
          {v.in_context && <p className="text-xs text-muted">{v.in_context}</p>}
          {v.examples && (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
              {v.examples.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
          {!!v.collocations?.length && <p className="text-xs text-muted">Collocations: {v.collocations.join(" · ")}</p>}
          <div className="flex items-center gap-3 pt-1">
            <button
              className={`${buttonClass.primary} px-3 py-1.5 text-xs`}
              disabled={!entry || saved !== "no"}
              onClick={async () => {
                if (!entry) return;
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
            <a href={CAMBRIDGE_URL(v.headword ?? hit.word)} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">
              Cambridge ↗
            </a>
          </div>
        </div>
      )}
      <p className="sr-only">{normTerm(hit.word)}</p>
    </div>
  );
}
