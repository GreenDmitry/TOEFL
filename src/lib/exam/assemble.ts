/**
 * Exam form planning (plan §5.5).
 *
 * 1. {@link requiredSlots} turns an exam request into the list of task-set
 *    slots the form needs (section × module × route × task type × level).
 * 2. {@link planAssembly} fills those slots from the user's item inventory.
 *    When untouched items are insufficient it reports what is missing and,
 *    depending on the chosen strategy, generates the missing items, mixes in
 *    already-used items at random, or both (requirements log).
 * 3. {@link estimateGeneration} prices the generation step.
 *
 * One item in the bank = one instance ("set") of a task type, so a slot with
 * `sets: 3` needs three distinct item ids.
 *
 * Pure and deterministic: all random choices come from `seed`.
 */
import {
  SECTION_ORDER,
  SECTION_SPECS,
  TASK_SPECS,
  type CefrLevel,
  type ModuleBlock,
  type Section,
  type TaskType,
} from "@config/exam";
import { hashString, shuffle } from "@/lib/bank/text";

export type ExamScope = "full" | "section" | "task_type" | "custom";
export type ExamDifficulty = "adaptive" | CefrLevel;
/** `base` = module 1 or a non-routed module; `harder` / `easier` = module-2 variants. */
export type SlotRoute = "base" | "harder" | "easier";

export interface ExamRequest {
  scope: ExamScope;
  /** Required for `section`; optional extra sections for `custom`. Ignored for `full`. */
  sections?: Section[];
  /** Required for `task_type` (exactly one) and used by `custom`. */
  taskTypes?: ModuleBlock[];
  difficulty: ExamDifficulty;
}

export interface Slot {
  section: Section;
  module: 1 | 2;
  route: SlotRoute;
  taskType: TaskType;
  level: CefrLevel;
  /** Number of distinct items (task instances) needed. */
  sets: number;
}

/** Level used for "adaptive" outside routed module 2 (C1 is the middle of the bank). */
export const ADAPTIVE_BASE_LEVEL: CefrLevel = "C1";
/** Module-2 route → bank level. */
export const ROUTE_LEVEL: Record<"harder" | "easier", CefrLevel> = { harder: "C2", easier: "B2" };

function assertSets(sets: number, taskType: TaskType): void {
  if (!Number.isInteger(sets) || sets < 1) throw new Error(`Invalid sets (${sets}) for ${taskType}`);
}

function sectionSlots(section: Section, difficulty: ExamDifficulty): Slot[] {
  const spec = SECTION_SPECS[section];
  const slots: Slot[] = [];
  spec.modules.forEach((blocks, i) => {
    const mod: 1 | 2 = i === 0 ? 1 : 2;
    const routed = difficulty === "adaptive" && spec.adaptive && mod === 2;
    if (routed) {
      // both variants must be ready: the route is only known after module 1
      for (const route of ["harder", "easier"] as const) {
        for (const b of blocks) {
          slots.push({ section, module: mod, route, taskType: b.taskType, level: ROUTE_LEVEL[route], sets: b.sets });
        }
      }
    } else {
      const level = difficulty === "adaptive" ? ADAPTIVE_BASE_LEVEL : difficulty;
      for (const b of blocks) slots.push({ section, module: mod, route: "base", taskType: b.taskType, level, sets: b.sets });
    }
  });
  return slots;
}

function blockSlot(block: ModuleBlock, difficulty: ExamDifficulty): Slot {
  assertSets(block.sets, block.taskType);
  return {
    section: TASK_SPECS[block.taskType].section,
    module: 1,
    route: "base",
    taskType: block.taskType,
    level: difficulty === "adaptive" ? ADAPTIVE_BASE_LEVEL : difficulty,
    sets: block.sets,
  };
}

/**
 * Slots needed for a request, in test order.
 *
 * - `full`: every section in `SECTION_ORDER`.
 * - `section`: the requested sections (deduplicated, re-ordered to `SECTION_ORDER`).
 * - Section layouts come from `SECTION_SPECS[s].modules`. With difficulty
 *   `adaptive`, an adaptive section's module 1 is C1 (`base`) and module 2 is
 *   planned twice — a `harder` C2 variant and an `easier` B2 variant
 *   (all harder blocks, then all easier blocks). Non-adaptive sections use C1.
 *   With a fixed level every module is `base` at that level.
 * - `task_type`: exactly one block `{taskType, sets}`, module 1, `base`,
 *   at the fixed level (C1 when adaptive).
 * - `custom`: section layouts for `sections` (if any) followed by one slot
 *   per entry of `taskTypes`.
 *
 * Speaking task types are included like any other; the caller decides
 * whether they are available.
 */
export function requiredSlots(req: ExamRequest): Slot[] {
  const orderedSections = (list: Section[]) => SECTION_ORDER.filter((s) => list.includes(s));
  switch (req.scope) {
    case "full":
      return SECTION_ORDER.flatMap((s) => sectionSlots(s, req.difficulty));
    case "section": {
      if (!req.sections?.length) throw new Error("scope 'section' needs at least one section");
      return orderedSections(req.sections).flatMap((s) => sectionSlots(s, req.difficulty));
    }
    case "task_type": {
      if (req.taskTypes?.length !== 1) throw new Error("scope 'task_type' needs exactly one task type");
      return [blockSlot(req.taskTypes[0], req.difficulty)];
    }
    case "custom": {
      const secs = orderedSections(req.sections ?? []).flatMap((s) => sectionSlots(s, req.difficulty));
      const blocks = (req.taskTypes ?? []).map((b) => blockSlot(b, req.difficulty));
      if (secs.length + blocks.length === 0) throw new Error("scope 'custom' needs sections or task types");
      return [...secs, ...blocks];
    }
  }
}

// ------------------------------------------------------------------ planning

export type BucketKey = `${TaskType}/${CefrLevel}`;
export const bucketKey = (taskType: TaskType, level: CefrLevel): BucketKey => `${taskType}/${level}`;

/** Item ids the user has / has not seen, per task type × level. */
export type Inventory = Partial<Record<BucketKey, { untouched: string[]; used: string[] }>>;

export type AssemblyStrategy = "untouched_only" | "mix_used" | "generate_missing" | "generate_then_mix";

export interface AssemblyOptions {
  strategy: AssemblyStrategy;
  /**
   * Cap on items to generate across the whole form (generate_* strategies).
   * Default: unlimited. With `generate_missing`, slots beyond the cap stay unfilled.
   */
  maxGenerate?: number;
  /** Seed for the random picks (default 0). */
  seed?: number;
}

export type ItemSource = "untouched" | "used" | "generate" | "unfilled";

export interface ItemAssignment {
  /** Bank item id; null when the item still has to be generated or could not be filled. */
  itemId: string | null;
  source: ItemSource;
}

export interface SlotAssignment {
  slot: Slot;
  /** Exactly `slot.sets` entries. */
  items: ItemAssignment[];
}

export interface BucketShortage {
  bucket: BucketKey;
  taskType: TaskType;
  level: CefrLevel;
  needed: number;
  untouchedAvailable: number;
  /** needed − untouched available (> 0). */
  missing: number;
}

export interface AssemblySummary {
  needed: number;
  untouched: number;
  used: number;
  toGenerate: number;
  unfilled: number;
  /** Breakdown of `toGenerate` per task type (for cost estimates). */
  generateByTaskType: Partial<Record<TaskType, number>>;
}

export interface AssemblyPlan {
  assignments: SlotAssignment[];
  /** Per bucket: items still missing after using every untouched item (only buckets with a shortage). */
  missing: Partial<Record<BucketKey, number>>;
  /** Same as `missing`, with context for the UI. */
  shortages: BucketShortage[];
  summary: AssemblySummary;
  /** True when every slot has an item or a generation job. */
  complete: boolean;
}

/**
 * Fill slots from the inventory.
 *
 * Per bucket (task type × level), in slot order:
 * 1. take untouched items in a seeded random order;
 * 2. for the remainder, by strategy:
 *    - `untouched_only`: leave `unfilled`;
 *    - `mix_used`: random used items, then `unfilled` if those run out;
 *    - `generate_missing`: mark `generate` (up to `maxGenerate`), rest `unfilled`;
 *    - `generate_then_mix`: `generate` up to `maxGenerate`, then random used items, then `unfilled`.
 *
 * The generation budget is consumed in slot order. An item id is never
 * assigned twice, even if it appears in several lists or buckets. The
 * random order per bucket is `shuffle(ids, seed ^ hashString(bucket + kind))`.
 */
export function planAssembly(slots: Slot[], inventory: Inventory, options: AssemblyOptions): AssemblyPlan {
  const seed = options.seed ?? 0;
  const strategy = options.strategy;
  const canGenerate = strategy === "generate_missing" || strategy === "generate_then_mix";
  const canUseUsed = strategy === "mix_used" || strategy === "generate_then_mix";
  let generateBudget = canGenerate ? Math.max(0, options.maxGenerate ?? Infinity) : 0;

  const taken = new Set<string>();
  const pools = new Map<BucketKey, { untouched: string[]; used: string[]; untouchedAvailable: number }>();
  const pool = (key: BucketKey) => {
    let p = pools.get(key);
    if (!p) {
      const inv = inventory[key];
      const untouched = shuffle([...new Set(inv?.untouched ?? [])], (seed ^ hashString(`${key}#untouched`)) >>> 0);
      const usedRaw = (inv?.used ?? []).filter((id) => !untouched.includes(id));
      const used = shuffle([...new Set(usedRaw)], (seed ^ hashString(`${key}#used`)) >>> 0);
      p = { untouched, used, untouchedAvailable: untouched.length };
      pools.set(key, p);
    }
    return p;
  };
  const draw = (list: string[]): string | null => {
    while (list.length) {
      const id = list.shift() as string;
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
    return null;
  };

  // pass 1: untouched for every slot (so generation budget isn't spent where untouched exist later)
  const firstPass: (string | null)[][] = slots.map((slot) => {
    assertSets(slot.sets, slot.taskType);
    const p = pool(bucketKey(slot.taskType, slot.level));
    return Array.from({ length: slot.sets }, () => draw(p.untouched));
  });

  const needByBucket = new Map<BucketKey, number>();
  const summary: AssemblySummary = { needed: 0, untouched: 0, used: 0, toGenerate: 0, unfilled: 0, generateByTaskType: {} };

  const assignments: SlotAssignment[] = slots.map((slot, si) => {
    const key = bucketKey(slot.taskType, slot.level);
    needByBucket.set(key, (needByBucket.get(key) ?? 0) + slot.sets);
    const p = pool(key);
    const items = firstPass[si].map((id): ItemAssignment => {
      summary.needed++;
      if (id) {
        summary.untouched++;
        return { itemId: id, source: "untouched" };
      }
      if (generateBudget > 0) {
        generateBudget--;
        summary.toGenerate++;
        summary.generateByTaskType[slot.taskType] = (summary.generateByTaskType[slot.taskType] ?? 0) + 1;
        return { itemId: null, source: "generate" };
      }
      if (canUseUsed) {
        const used = draw(p.used);
        if (used) {
          summary.used++;
          return { itemId: used, source: "used" };
        }
      }
      summary.unfilled++;
      return { itemId: null, source: "unfilled" };
    });
    return { slot, items };
  });

  const shortages: BucketShortage[] = [];
  const missing: Partial<Record<BucketKey, number>> = {};
  for (const [bucket, needed] of needByBucket) {
    const available = pools.get(bucket)?.untouchedAvailable ?? 0;
    const short = needed - available;
    if (short > 0) {
      const [taskType, level] = bucket.split("/") as [TaskType, CefrLevel];
      missing[bucket] = short;
      shortages.push({ bucket, taskType, level, needed, untouchedAvailable: available, missing: short });
    }
  }
  // NB: `untouchedAvailable` counts unique ids in the bucket; if the same id is
  // listed in two buckets, the planner still uses it only once.

  return { assignments, missing, shortages, summary, complete: summary.unfilled === 0 };
}

// ------------------------------------------------------------------ cost

export interface GenerationCostOptions {
  /** USD per generated (and validated) item, per task type. */
  perItemUsd?: Partial<Record<TaskType, number>>;
  /** Fallback USD per item. Default 0.10. */
  defaultUsd?: number;
  /** Wall-clock seconds per item for one worker. Default 60. */
  perItemSec?: number;
  /** Parallel generation workers. Default 4. */
  concurrency?: number;
}

/**
 * Rough generation estimate:
 * `usd = Σ_taskType count · (perItemUsd[taskType] ?? defaultUsd)` (rounded to cents),
 * `minutes = ceil(toGenerate / concurrency) · perItemSec / 60`.
 * Counts without a per-task breakdown are priced at `defaultUsd`.
 */
export function estimateGeneration(
  summary: Pick<AssemblySummary, "toGenerate"> & Partial<Pick<AssemblySummary, "generateByTaskType">>,
  options: GenerationCostOptions = {},
): { usd: number; minutes: number } {
  const { perItemUsd = {}, defaultUsd = 0.1, perItemSec = 60, concurrency = 4 } = options;
  let usd = 0;
  let counted = 0;
  for (const [t, n] of Object.entries(summary.generateByTaskType ?? {}) as [TaskType, number][]) {
    usd += n * (perItemUsd[t] ?? defaultUsd);
    counted += n;
  }
  usd += Math.max(0, summary.toGenerate - counted) * defaultUsd;
  const waves = Math.ceil(summary.toGenerate / Math.max(1, Math.floor(concurrency)));
  return { usd: Math.round(usd * 100) / 100, minutes: (waves * perItemSec) / 60 };
}
