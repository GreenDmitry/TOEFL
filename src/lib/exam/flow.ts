import { SECTION_ORDER, SECTION_SPECS, TASK_SPECS, type CefrLevel, type Section, type TaskType } from "@config/exam";
import { roundToHalfBand } from "@config/scoring";
import type { ExamDifficulty, SlotRoute } from "./assemble";
import { routeForFixedLevel } from "./rules";
import { examReport, module1Pct, objectiveSectionBand, routeModule2, writingSectionBand, type ExamReport, type ObjectiveRoute, type WritingPart } from "./score";

/**
 * Exam runtime (pure): the saved structure of an exam, the order tasks are
 * served in, module-2 routing, and the final report from the answers.
 */
export interface StructureSlot {
  section: Section;
  module: 1 | 2;
  route: SlotRoute;
  taskType: TaskType;
  level: CefrLevel;
  items: string[];
}
export interface ExamStructure {
  slots: StructureSlot[];
}

export const sectionsOf = (s: ExamStructure): Section[] => SECTION_ORDER.filter((sec) => s.slots.some((x) => x.section === sec));

/** Module 2 of this section is routed (adaptive exam, adaptive section). */
export const isRouted = (s: ExamStructure, section: Section) => s.slots.some((x) => x.section === section && x.route !== "base");

/** Items of one module, in slot order. Routed module 2 needs the route. */
export function moduleItems(s: ExamStructure, section: Section, module: 1 | 2, route?: "harder" | "easier"): string[] {
  return s.slots
    .filter((x) => x.section === section && x.module === module && (x.route === "base" || x.route === route))
    .flatMap((x) => x.items);
}

export const modulesOf = (s: ExamStructure, section: Section): (1 | 2)[] =>
  ([1, 2] as const).filter((m) => s.slots.some((x) => x.section === section && x.module === m));

export interface ExamAnswer {
  itemId: string;
  taskType: TaskType;
  section: Section;
  module: 1 | 2;
  difficulty: number;
  correct: number;
  total: number;
  /** rated tasks (writing email/discussion, speaking) */
  band?: number;
}

/** After module 1 of a routed section: harder or easier. */
export function routeAfterModule1(answers: ExamAnswer[], section: Section): "harder" | "easier" {
  return routeModule2(module1Pct(answers.filter((a) => a.section === section)));
}

export interface SectionResult {
  band: number;
  route: ObjectiveRoute | null;
  detail: string;
}

/** Section bands (estimates) and the overall/partial band. Unanswered tasks count as 0. */
export function buildReport(
  s: ExamStructure,
  difficulty: ExamDifficulty,
  answers: ExamAnswer[],
  routes: Partial<Record<Section, "harder" | "easier">>,
): { sections: Partial<Record<Section, SectionResult>>; report: ExamReport } {
  const out: Partial<Record<Section, SectionResult>> = {};
  for (const section of sectionsOf(s)) {
    const mine = answers.filter((a) => a.section === section);
    if (section === "reading" || section === "listening") {
      const route: ObjectiveRoute = isRouted(s, section) ? (routes[section] ?? "easier") : difficulty === "adaptive" ? "unrouted" : routeForFixedLevel(difficulty);
      const scored = mine.filter((a) => a.total > 0);
      if (!scored.length) continue;
      const r = objectiveSectionBand(section, scored, route);
      out[section] = { band: r.band, route, detail: `${Math.round(r.pct * 100)} % (difficulty-weighted)` };
    } else if (section === "writing") {
      const parts: WritingPart[] = mine.flatMap((a): WritingPart[] =>
        a.taskType === "build_a_sentence"
          ? a.total > 0
            ? [{ taskType: "build_a_sentence", pct: a.correct / a.total }]
            : []
          : typeof a.band === "number" && (a.taskType === "write_email" || a.taskType === "write_academic_discussion")
            ? [{ taskType: a.taskType, band: a.band }]
            : [],
      );
      if (!parts.length) continue;
      const r = writingSectionBand(parts);
      out[section] = { band: r.band, route: null, detail: Object.entries(r.components).map(([k, v]) => `${TASK_SPECS[k as TaskType].label} ${v}`).join(" · ") };
    } else {
      const bands = mine.map((a) => a.band).filter((b): b is number => typeof b === "number");
      if (!bands.length) continue;
      out[section] = { band: roundToHalfBand(bands.reduce((x, y) => x + y, 0) / bands.length), route: null, detail: `${bands.length} rated task${bands.length > 1 ? "s" : ""}` };
    }
  }
  const report = examReport(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v!.band])) as Partial<Record<Section, number>>);
  return { sections: out, report };
}

export const sectionMinutes = (section: Section) => SECTION_SPECS[section].timeLimitSec / 60;
