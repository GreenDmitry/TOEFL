import { SECTION_ORDER, SECTION_SPECS, type CefrLevel, type Section } from "@config/exam";
import { MODULE_2_ROUTING_THRESHOLD, OBJECTIVE_BAND_TABLES } from "@config/scoring";
import type { ObjectiveRoute } from "./score";

/**
 * Exam rules shown to the learner ("How it works") and the scoring choices
 * behind them. Numbers come from config, so the notes never drift from the code.
 */

/** Manual mode: a fixed level uses the band table that matches what it can show. */
export function routeForFixedLevel(level: CefrLevel): ObjectiveRoute {
  return level === "B2" ? "easier" : level === "C2" ? "harder" : "unrouted";
}

const maxBand = (r: ObjectiveRoute) => Math.max(...OBJECTIVE_BAND_TABLES.reading[r].map((p) => p.band));
const minBand = (r: ObjectiveRoute) => Math.min(...OBJECTIVE_BAND_TABLES.reading[r].map((p) => p.band));
const pct = (x: number) => `${Math.round(x * 100)} %`;
const mins = (s: Section) => SECTION_SPECS[s].timeLimitSec / 60;

export const ADAPTIVE_RULES: string[] = [
  "Reading and Listening each have two modules. Module 1 is the same for everyone: C1-level tasks.",
  `When module 1 ends, the app counts your correct answers. At ${pct(MODULE_2_ROUTING_THRESHOLD)} or more, module 2 is the HARDER version (C2 tasks); below that, the EASIER version (B2 tasks). You don't see which one you got until the report.`,
  `Your section band uses every answer from both modules, weighted by task difficulty (harder tasks count more). The harder route can reach band ${maxBand("harder")}; the easier route is capped at ${maxBand("easier")} — so module 1 matters most.`,
  "Writing and Speaking are not adaptive: their tasks are C1. Writing emails/discussions are rated by AI against the band descriptors; Speaking uses speech assessment (pronunciation, fluency, intonation) plus an AI rating of content.",
  `Timed exams give each section its own clock: ${SECTION_ORDER.map((s) => `${SECTION_SPECS[s].label} ${mins(s)} min`).join(", ")}. When time runs out, unanswered tasks count as wrong and the next section starts.`,
  "No feedback until the end, audio plays once, and the dictionary is off — like the real test.",
  "The overall band is the average of the four section bands, rounded to the nearest 0.5. Scores are estimates from our own band tables, not official ETS scores.",
];

export const MANUAL_RULES: string[] = [
  "Every task in the exam is at the level you choose. Nothing adapts during the test.",
  `Band ranges depend on the level: an all-B2 exam reports at most band ${maxBand("easier")} (easy tasks can't show a 5+ level), C1 uses the standard table (${minBand("unrouted")}–${maxBand("unrouted")}), and C2 the harder one (from ${minBand("harder")} up to ${maxBand("harder")}).`,
  "Use it to train a specific level; use Adaptive for the most realistic score estimate.",
  "Timing, no feedback until the end, audio once and AI rating of Writing/Speaking work exactly as in the adaptive exam.",
];

/** Practice "Auto" level (Elo) — shown under the level picker. */
export const AUTO_RULES: string[] = [
  "Every answer updates a skill rating for this task type. Right answers on hard tasks raise it more than right answers on easy ones; Writing and Speaking bands count as results too.",
  "Each task has its own difficulty rating, which also adjusts from your answers, so the bank calibrates itself over time.",
  "Auto picks the next task so that you should get it right about 70 % of the time: hard enough to learn from, not discouraging.",
  "If the best level has no new tasks left, Auto tries the neighbouring level before asking you to generate or reuse one.",
  "Your rating is 'calibrating' for the first few answers; after about 5 it is reliable and Auto is selected by default (you can always pick B2/C1/C2 instead).",
];
