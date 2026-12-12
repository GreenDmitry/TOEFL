import type { BankItem } from "@/lib/practice/client";
import type { ObjectiveScore } from "@/lib/practice/score";

export interface PlayerResult {
  userAnswer: unknown;
  score: ObjectiveScore;
  /** extra data stored in responses.scores / feedback (e.g. writing rubric) */
  scores?: Record<string, unknown>;
  feedback?: unknown;
}

export interface PlayerProps {
  item: BankItem;
  /** Called once when the user submits; the player then shows feedback. */
  onSubmit: (r: PlayerResult) => void | Promise<void>;
  /** Called when the user moves on after reading the feedback. */
  onNext: () => void;
  isLast: boolean;
  /** Exam mode: no feedback (the runner moves on at once), audio once, rated tasks scored later. */
  exam?: boolean;
}
