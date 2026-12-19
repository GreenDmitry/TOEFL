import "server-only";
import { planTrim } from "./trim";
import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { CEFR_LEVELS, TASK_SPECS, type CefrLevel, type TaskType } from "@config/exam";
import { topicPool } from "@config/topics";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { callStructured, embed, type UsageContext } from "@/lib/ai/structured";
import { loadExemplar, loadPrompt, versionTag } from "./prompts";
import { taskDef } from "./tasks";
import { normalise } from "./text";
import { effectiveSettings } from "@/lib/settings";
import { pickGenerator } from "./models";
import { recordItemAudio } from "@/lib/audio/tts";
import { focusSpec } from "@config/focus";
import { generateEffort, validateEffort } from "@config/generation";
import { CEFR_ESTIMATES, LEVEL_BASE, type BuiltItem } from "./types";

export const DUPLICATE_SIMILARITY = 0.9;

/** Re-runs the blind review of a stored item with a given model (A/B tests, re-validation after model changes). */
export async function reviewStored(
  taskType: TaskType,
  built: BuiltItem,
  level: CefrLevel,
  model: string,
  usage: UsageContext,
  effort: "low" | "medium" | "high" = "high",
) {
  const def = taskDef(taskType);
  const vsys = loadPrompt("_shared/validate.system.md");
  const vspec = loadPrompt(`${taskType}/validate.md`);
  const review = await callStructured({
    model,
    instructions: `${vsys.body}\n\n${vspec.body}\n\nTask format summary: ${TASK_SPECS[taskType].summary}`,
    input: `Intended CEFR level: ${level}\n\nItem as the test taker sees it:\n${JSON.stringify(def.blindView(built), null, 2)}`,
    schema: validatorSchema(def.blindSchema),
    name: `${taskType}_review`,
    effort,
    usage,
  });
  const cmp = def.compareBlind(built, review.data.blind);
  const failed = Object.entries(review.data.checks)
    .filter(([, ok]) => !ok)
    .map(([k]) => k);
  return {
    accept: review.data.verdict === "accept" && cmp.match && failed.length === 0,
    issues: [...cmp.issues, ...review.data.issues, ...(failed.length ? [`failed: ${failed.join(",")}`] : [])],
    cost: review.costUsd,
    est: review.data.cefr_estimate,
  };
}

export type GenerateStatus = "validated" | "rejected" | "duplicate" | "format_failed";

export interface GenerateResult {
  status: GenerateStatus;
  taskType: TaskType;
  targetLevel: CefrLevel;
  level?: CefrLevel;
  itemId?: string;
  topic: string;
  costUsd: number;
  ms: number;
  issues: string[];
}

export interface GenerateOptions {
  ownerId: string;
  taskType: TaskType;
  level: CefrLevel;
  topic?: string;
  /** usage_log route label */
  route?: string;
  /** Override the generator model (e.g. a stronger model for C2). */
  generateModel?: string;
  /** Weak-spot category to target (config/focus.ts). */
  focus?: string;
  /** "default" when the user is waiting (on-demand); bank fills use OPENAI_GENERATE_TIER (flex: half price, slower). */
  tier?: "flex" | "default";
}

const DAILY_GENRES = ["email", "notice", "schedule", "menu", "social_post", "form"] as const;

/** Short human label of a stored item, used to steer the generator away from repeats. */
export function itemLabel(content: Record<string, unknown> | null): string {
  if (!content) return "";
  const c = content as { title?: string; course?: string; context_line?: string; professor_post?: string };
  return (c.title ?? c.course ?? c.context_line ?? c.professor_post ?? "").toString().slice(0, 90);
}

async function pickTopicAndRecent(ownerId: string, taskType: TaskType) {
  const { data } = await supabaseAdmin()
    .from("items")
    .select("topic, content, created_at")
    .eq("owner_id", ownerId)
    .eq("task_type", taskType)
    .order("created_at", { ascending: false })
    .limit(400);
  const counts = new Map<string, number>();
  for (const r of data ?? []) if (r.topic) counts.set(r.topic, (counts.get(r.topic) ?? 0) + 1);
  const pool = topicPool(taskType);
  const min = Math.min(...pool.map((t) => counts.get(t) ?? 0));
  const candidates = pool.filter((t) => (counts.get(t) ?? 0) === min);
  const topic = candidates[randomInt(candidates.length)];
  const recent = (data ?? []).slice(0, 15).map((r) => itemLabel(r.content as Record<string, unknown>)).filter(Boolean);

  let genre: string | undefined;
  if (taskType === "read_daily_life") {
    const g = new Map<string, number>();
    for (const r of data ?? []) {
      const x = (r.content as { genre?: string } | null)?.genre;
      if (x) g.set(x, (g.get(x) ?? 0) + 1);
    }
    const gmin = Math.min(...DAILY_GENRES.map((x) => g.get(x) ?? 0));
    const gc = DAILY_GENRES.filter((x) => (g.get(x) ?? 0) === gmin);
    genre = gc[randomInt(gc.length)];
  }
  return { topic, recent, genre };
}

const ValidatorChecks = z.object({
  natural_english: z.boolean(),
  matches_task_format: z.boolean().describe("Matches the 2026 task format and length limits"),
  no_answer_leakage: z.boolean().describe("true if not applicable"),
  distractors_plausible: z.boolean().describe("true if not applicable (writing prompts)"),
  accurate_and_appropriate: z.boolean().describe("Factually sound, neutral, suitable topic"),
});

function validatorSchema(blind: z.ZodType) {
  return z.object({
    blind,
    checks: ValidatorChecks,
    cefr_estimate: z.enum(CEFR_ESTIMATES),
    difficulty_adjust: z.number().int().describe("-100 … +100"),
    issues: z.array(z.string()),
    flagged_questions: z
      .array(z.number().int())
      .describe("Numbers (from 1) of every question that has a problem listed in issues. Empty when no question is at fault or the item has no questions."),
    verdict: z.enum(["accept", "reject"]),
  });
}

function dedupeOrders(orders: number[][]): number[][] {
  const seen = new Set<string>();
  return orders.filter((o) => {
    const k = o.join(",");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const sha256 = (s: string) => createHash("sha256").update(normalise(s)).digest("hex");
const vec = (v: number[]) => `[${v.join(",")}]`;

/** Generates, checks, validates and stores ONE item. Never throws for quality failures. */
export async function generateItem(o: GenerateOptions): Promise<GenerateResult> {
  const env = serverEnv();
  const t0 = Date.now();
  const def = taskDef(o.taskType);
  const usage: UsageContext = { ownerId: o.ownerId, route: o.route ?? `bank.${o.taskType}`, scope: "bank" };
  if (!env.OPENAI_MODEL_GENERATE || !env.OPENAI_MODEL_SCORE)
    throw new Error("OPENAI_MODEL_GENERATE and OPENAI_MODEL_SCORE must be set");
  const genModel =
    o.generateModel ??
    pickGenerator(o.taskType, o.level, {
      generate: env.OPENAI_MODEL_GENERATE,
      strong: env.OPENAI_MODEL_GENERATE_STRONG,
      c2: env.OPENAI_MODEL_GENERATE_C2,
    });

  const tier = o.tier ?? env.OPENAI_GENERATE_TIER;
  const genEffort = generateEffort(o.taskType);
  const [ctx, settings] = await Promise.all([pickTopicAndRecent(o.ownerId, o.taskType), effectiveSettings(o.ownerId)]);
  const topic = o.topic ?? ctx.topic;
  let cost = 0;
  const result = (status: GenerateStatus, issues: string[], extra: Partial<GenerateResult> = {}): GenerateResult => ({
    status,
    taskType: o.taskType,
    targetLevel: o.level,
    topic,
    costUsd: Math.round(cost * 1e6) / 1e6,
    ms: Date.now() - t0,
    issues,
    ...extra,
  });

  // ---- 1. generate (static instructions first for prompt caching)
  const sys = loadPrompt("_shared/generate.system.md");
  const spec = loadPrompt(`${o.taskType}/generate.md`);
  // Section-wide rules for audio tasks (spoken English that survives text-to-speech).
  const listeningRules =
    def.section === "listening" ? loadPrompt("_shared/listening-rules.md") : def.section === "speaking" ? loadPrompt("_shared/speaking-rules.md") : null;
  const instructions = [
    sys.body,
    ...(listeningRules ? [listeningRules.body] : []),
    spec.body,
    "## Example of the required format and quality",
    "Do NOT reuse its topic, names or wording. It illustrates structure only.",
    "```json",
    JSON.stringify(loadExemplar(o.taskType)),
    "```",
  ].join("\n\n");
  const request = [
    `Target CEFR level: ${o.level}`,
    `Topic: ${topic}`,
    ctx.genre ? `Genre: ${ctx.genre}` : "",
    o.focus && focusSpec(o.focus) ? focusSpec(o.focus)!.instruction : "",
    ctx.recent.length ? `Existing items to avoid repeating (different angle, names and wording):\n- ${ctx.recent.join("\n- ")}` : "",
    "Write ONE new item now.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const gen = await callStructured({
    model: genModel,
    instructions,
    input: request,
    schema: def.genSchema,
    name: `${o.taskType}_item`,
    effort: genEffort,
    tier,
    usage,
  });
  cost += gen.costUsd;
  const steps: string[] = [`generate ${Math.round(gen.ms / 1000)}s`];
  let g = gen.data;

  // ---- 2. deterministic format checks, one repair attempt
  let formatIssues = def.formatCheck(g);
  if (formatIssues.length) {
    const fix = await callStructured({
      model: genModel,
      instructions,
      input: `${request}\n\nYour previous item:\n${JSON.stringify(g)}\n\nIt has these problems:\n- ${formatIssues.join("\n- ")}\n\nReturn the complete corrected item, fixing every problem and keeping everything else that was good.`,
      schema: def.genSchema,
      name: `${o.taskType}_item`,
      effort: genEffort,
      tier,
      usage,
    });
    cost += fix.costUsd;
    steps.push(`format-fix ${Math.round(fix.ms / 1000)}s`);
    g = fix.data;
    formatIssues = def.formatCheck(g);
    if (formatIssues.length) return result("format_failed", formatIssues);
  }

  let built: BuiltItem = def.build(g, randomInt(1_000_000));

  // ---- 3. duplicates: exact hash, then embedding similarity
  const dup = async (b: BuiltItem) => {
    const contentHash = sha256(b.dedupText);
    const { data: same } = await supabaseAdmin()
      .from("items")
      .select("id")
      .eq("owner_id", o.ownerId)
      .eq("task_type", o.taskType)
      .eq("content_hash", contentHash)
      .limit(1);
    if (same?.length) return { duplicate: "identical content already in the bank", contentHash, embedding: [] as number[], nearest: undefined };
    const embedding = await embed(b.dedupText, usage);
    const { data: similar } = await supabaseAdmin().rpc("similar_items", {
      p_owner: o.ownerId,
      p_task_type: o.taskType,
      p_embedding: vec(embedding),
      p_limit: 1,
    });
    const nearest = (similar as { id: string; similarity: number }[] | null)?.[0];
    const duplicate =
      nearest && nearest.similarity >= DUPLICATE_SIMILARITY
        ? `too similar to item ${nearest.id} (${nearest.similarity.toFixed(3)})`
        : null;
    return { duplicate, contentHash, embedding, nearest };
  };
  let d = await dup(built);
  if (d.duplicate) return result("duplicate", [d.duplicate]);

  // ---- 4. blind validation with the strongest model (+ one repair round)
  const vsys = loadPrompt("_shared/validate.system.md");
  const vspec = loadPrompt(`${o.taskType}/validate.md`);
  const reviewOnce = async (b: BuiltItem, model: string) => {
    const review = await callStructured({
      model,
      instructions: `${vsys.body}\n\n${listeningRules ? listeningRules.body + "\n\n" : ""}${vspec.body}\n\nTask format summary: ${TASK_SPECS[o.taskType].summary}`,
      input: `Intended CEFR level: ${o.level}\n\nItem as the test taker sees it:\n${JSON.stringify(def.blindView(b), null, 2)}`,
      schema: validatorSchema(def.blindSchema),
      name: `${o.taskType}_review`,
      effort: validateEffort(o.taskType),
      usage,
    });
    cost += review.costUsd;
    steps.push(`review ${Math.round(review.ms / 1000)}s`);
    const v = review.data;
    const cmp = def.compareBlind(b, v.blind);
    const issues = [...cmp.issues, ...v.issues];
    const failedChecks = Object.entries(v.checks)
      .filter(([, ok]) => !ok)
      .map(([k]) => k);
    if (failedChecks.length) issues.push(`failed checks: ${failedChecks.join(", ")}`);
    const est = v.cefr_estimate;
    // Bank levels are B2–C2: items the reviewer rates below B2 are not useful for a 5.5 (C1) target.
    const levelOk = (CEFR_LEVELS as readonly string[]).includes(est);
    if (!levelOk) issues.push(`below bank range: reviewer estimate ${est} (target ${o.level})`);
    const quality = v.verdict === "accept" && cmp.match && failedChecks.length === 0;
    return { review, v, cmp, issues, est, levelOk, accepted: quality && levelOk };
  };
  /** Runs the configured validator(s) in order; an item must pass ALL of them (stops at the first rejection). */
  const validate = async (b: BuiltItem) => {
    const runs: Awaited<ReturnType<typeof reviewOnce>>[] = [];
    for (const model of settings.validatorModels) {
      const run = await reviewOnce(b, model);
      runs.push(run);
      if (!run.accepted) break;
    }
    const last = runs[runs.length - 1];
    const multi = runs.length > 1;
    const alternatives = runs.flatMap((x) => ((x.cmp.answerKeyPatch?.alternatives as number[][] | undefined) ?? []));
    return {
      ...last,
      accepted: runs.length === settings.validatorModels.length && runs.every((x) => x.accepted),
      issues: runs.flatMap((x) => x.issues.map((i) => (multi ? `[${x.review.model}] ${i}` : i))),
      cmp: { ...last.cmp, answerKeyPatch: alternatives.length ? { alternatives: dedupeOrders(alternatives) } : last.cmp.answerKeyPatch },
      models: runs.map((x) => x.review.model),
      /** every configured validator reviewed it (the chain stops at the first rejection) */
      complete: runs.length === settings.validatorModels.length,
      est: runs[0].est,
      levelOk: runs.every((x) => x.levelOk),
    };
  };

  let r = await validate(built);
  let repaired = false;
  const firstIssues = r.issues;
  /** questions dropped instead of rejecting the item (numbers as the reviewer saw them) */
  let trimmed: number[] | undefined;
  const tryTrim = (res: typeof r) => {
    const gq = (g as { questions?: unknown[] }).questions;
    if (res.accepted || !def.trim || !res.levelOk || !res.complete || !Array.isArray(gq)) return false;
    const drop = planTrim({
      checks: res.v.checks,
      flagged: res.v.flagged_questions ?? [],
      blindIssues: res.cmp.issues,
      count: gq.length,
      min: def.trim.min,
      keepFirst: def.trim.keepFirst,
    });
    if (!drop) return false;
    const g2 = { ...(g as object), questions: gq.filter((_, i) => !drop.includes(i)) } as typeof g;
    // the shorter item must still match the format (type variety may narrow)
    if (def.formatCheck(g2).some((x: string) => !/should cover at least/.test(x))) return false;
    g = g2;
    built = def.build(g, randomInt(1_000_000));
    trimmed = drop.map((i) => i + 1);
    steps.push(`trimmed Q${trimmed.join(",Q")}`);
    return true;
  };
  if (!r.accepted && !tryTrim(r)) {
    // Send the reviewer's findings back to the generator once.
    const fix = await callStructured({
      model: genModel,
      instructions,
      input:
        `${request}\n\nYour previous item:\n${JSON.stringify(g)}\n\n` +
        `A strict reviewer solved it WITHOUT the answer key and reported these problems:\n- ${r.issues.join("\n- ")}\n` +
        (!r.levelOk ? `\nThe reviewer judged its level as ${r.est}; raise the language and question demand to genuinely reach ${o.level}.\n` : "") +
        `\nReturn the complete corrected item. Fix every problem (e.g. remove ambiguity, rewrite weak distractors, change targets), keep what was good.`,
      schema: def.genSchema,
      name: `${o.taskType}_item`,
      effort: genEffort,
      tier,
      usage,
    });
    cost += fix.costUsd;
    steps.push(`repair ${Math.round(fix.ms / 1000)}s`);
    const fixIssues = def.formatCheck(fix.data);
    if (!fixIssues.length) {
      g = fix.data;
      built = def.build(g, randomInt(1_000_000));
      d = await dup(built);
      if (d.duplicate) return result("duplicate", [d.duplicate]);
      r = await validate(built);
      repaired = true;
      tryTrim(r);
    }
  }

  // ---- 5. decision
  const { v, cmp: cmp0, issues, est, levelOk, review } = r;
  const accepted = r.accepted || !!trimmed;
  // a trimmed item was rebuilt: the old blind comparison no longer applies to its key
  const cmp = trimmed ? { ...cmp0, answerKeyPatch: undefined, explanationPatch: undefined } : cmp0;
  const { contentHash, embedding, nearest } = d;
  // Keep the TARGET level: the reviewer's CEFR estimates proved systematically low
  // (C2-targeted items rated B2), so they only nudge the internal difficulty.
  // Phase 5 recalibrates difficulty from real responses (Elo).
  const level: CefrLevel = o.level;
  const estShift = levelOk ? (CEFR_LEVELS.indexOf(est as CefrLevel) - CEFR_LEVELS.indexOf(o.level)) * 50 : 0;

  const answerKey =
    built.answer_key && cmp.answerKeyPatch ? { ...(built.answer_key as object), ...cmp.answerKeyPatch } : built.answer_key;

  const { data: row, error } = await supabaseAdmin()
    .from("items")
    .insert({
      owner_id: o.ownerId,
      section: def.section,
      task_type: o.taskType,
      cefr_level: level,
      difficulty: LEVEL_BASE[level] + Math.max(-150, Math.min(150, v.difficulty_adjust + estShift)),
      content: built.content,
      answer_key: answerKey,
      explanation: cmp.explanationPatch ?? built.explanation,
      // Audio items stay "draft" until their recordings are uploaded.
      status: accepted ? (def.audio ? "draft" : "validated") : "rejected",
      validator_report: {
        verdict: v.verdict,
        accepted,
        target_level: o.level,
        cefr_estimate: est,
        difficulty_adjust: v.difficulty_adjust,
        checks: v.checks,
        blind_match: cmp.match,
        issues,
        repaired,
        trimmed: trimmed ?? null,
        focus: o.focus ?? null,
        first_review_issues: repaired ? firstIssues : undefined,
        nearest_similarity: nearest?.similarity ?? null,
        models: { generate: gen.model, validate: r.models },
        tiers: { generate: gen.serviceTier, validate: review.serviceTier },
        effort: { generate: genEffort, validate: validateEffort(o.taskType) },
        steps,
        cost_usd: Math.round(cost * 1e6) / 1e6,
        ms: Date.now() - t0,
      },
      source: "ai",
      prompt_version: versionTag([sys, ...(listeningRules ? [listeningRules] : []), spec, vsys, vspec]),
      topic,
      content_hash: contentHash,
      embedding: vec(embedding),
    })
    .select("id")
    .single();
  if (error) throw new Error(`insert failed: ${error.message}`);

  // ---- 6. listening/speaking: record audio only for accepted items
  if (accepted && def.audio) {
    try {
      const tAudio = Date.now();
      const rec = await recordItemAudio({
        ownerId: o.ownerId,
        itemId: row.id,
        plan: def.audio(built),
        level,
        scope: "bank",
        route: usage.route,
      });
      cost += rec.costUsd;
      const { data: cur } = await supabaseAdmin().from("items").select("validator_report").eq("id", row.id).single();
      await supabaseAdmin()
        .from("items")
        .update({
          status: "validated",
          content: { ...(built.content as object), audio: rec.clips },
          audio_paths: rec.clips.map((c) => c.path),
          validator_report: {
            ...((cur?.validator_report as object) ?? {}),
            audio: { duration_sec: Math.round(rec.durationSec * 10) / 10, voices: rec.voices, cost_usd: rec.costUsd, ms: Date.now() - tAudio },
            cost_usd: Math.round(cost * 1e6) / 1e6,
            ms: Date.now() - t0,
          },
        })
        .eq("id", row.id);
    } catch (e) {
      const msg = `audio failed: ${(e as Error).message}`;
      await supabaseAdmin().from("items").update({ status: "rejected" }).eq("id", row.id);
      return result("rejected", [...issues, msg], { itemId: row.id, level });
    }
  }

  return result(accepted ? "validated" : "rejected", issues, { itemId: row.id, level });
}

/** Rough upper bound for one item (generation + repair + validation), used for the budget pre-check. */
export const ITEM_COST_ESTIMATE_USD = 0.25;
