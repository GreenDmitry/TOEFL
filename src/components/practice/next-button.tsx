"use client";
import { useEffect } from "react";
import { buttonClass } from "../ui";

/** "Next" after feedback; Enter also advances (plan §5 keyboard shortcuts). */
export function NextButton({ onNext, isLast }: { onNext: () => void; isLast: boolean }) {
  useEffect(() => {
    const t = setTimeout(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault();
          onNext();
        }
      };
      window.addEventListener("keydown", onKey);
      cleanup = () => window.removeEventListener("keydown", onKey);
    }, 300); // ignore the Enter that submitted
    let cleanup = () => {};
    return () => {
      clearTimeout(t);
      cleanup();
    };
  }, [onNext]);
  return (
    <button className={buttonClass.primary} onClick={onNext} autoFocus>
      {isLast ? "Finish" : "Next"} <span className="text-xs opacity-70">↵</span>
    </button>
  );
}
