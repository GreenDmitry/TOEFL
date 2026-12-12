import "server-only";
import { z } from "zod";
import { cleanEnv } from "./env-clean";

/**
 * Server-only environment. Never import this from a Client Component.
 * Model names are read from env so they can be swapped (plan §1).
 */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optional = z.string().trim().min(1).optional().catch(undefined);

const ServerEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  OWNER_EMAIL: z.email().transform((e) => e.toLowerCase()),
  /** Default daily cap for practice + scoring; adjustable in Settings up to MAX_DAILY_BUDGET_USD. */
  DAILY_BUDGET_USD: z.coerce.number().positive().default(3),
  /** Hard ceiling for the in-app daily cap. */
  MAX_DAILY_BUDGET_USD: z.coerce.number().positive().default(10),
  /** Monthly cap for item-bank generation + validation (separate from practice). */
  BANK_BUDGET_USD: z.coerce.number().positive().default(15),
  /** Hard ceiling for the in-app monthly bank cap. */
  MAX_BANK_BUDGET_USD: z.coerce.number().positive().default(50),
  /** IANA zone that defines "today" for the budget cap. An invalid zone falls back to UTC (logged). */
  BUDGET_TIMEZONE: z
    .string()
    .default("UTC")
    .transform((tz) => {
      if (isValidTimeZone(tz)) return tz;
      console.warn(`BUDGET_TIMEZONE is not a valid IANA time zone (e.g. "Asia/Jerusalem"); using UTC`);
      return "UTC";
    }),

  OPENAI_API_KEY: optional,
  OPENAI_MODEL_GENERATE: optional,
  OPENAI_MODEL_SCORE: optional,
  /** Primary (cheaper) item validator; OPENAI_MODEL_SCORE is the "strong" one. */
  OPENAI_MODEL_VALIDATE: z.string().default("gpt-6.2-sol"),
  /** Generator for multiple-choice reading (needs strong distractors). */
  OPENAI_MODEL_GENERATE_STRONG: optional,
  /** Generator for C2 items. */
  OPENAI_MODEL_GENERATE_C2: optional,
  OPENAI_MODEL_TTS: z.string().default("gpt-4o-mini-tts"),
  OPENAI_MODEL_STT: optional,
  OPENAI_MODEL_REALTIME: optional,
  OPENAI_MODEL_AUDIO_EVAL: optional,
  OPENAI_MODEL_EMBED: z.string().default("text-embedding-3-small"),
  /** Dictionary lookups (Vocabulary): the cheapest model is plenty. */
  OPENAI_MODEL_LOOKUP: z.string().default("gpt-6-luna"),
  /** OpenAI processing tier for item generation: flex (50 % cheaper, slower) or default. */
  OPENAI_GENERATE_TIER: z.enum(["flex", "default"]).default("flex"),
  AZURE_SPEECH_KEY: optional,
  AZURE_SPEECH_REGION: optional,
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const raw = Object.fromEntries(Object.keys(ServerEnv.shape).map((k) => [k, cleanEnv(process.env[k])]));
  const parsed = ServerEnv.safeParse(raw);
  if (!parsed.success) {
    // Names + reasons only — never echo values (they may be secrets).
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")} (${raw[String(i.path[0])] === undefined ? "missing" : i.message})`)
      .join(", ");
    throw new Error(`Invalid server environment: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Booleans only — safe to return to the owner for a config status view. */
export function configStatus() {
  const e = serverEnv();
  return {
    openai: Boolean(e.OPENAI_API_KEY),
    models: {
      generate: Boolean(e.OPENAI_MODEL_GENERATE),
      score: Boolean(e.OPENAI_MODEL_SCORE),
      tts: Boolean(e.OPENAI_MODEL_TTS && e.OPENAI_API_KEY),
      stt: Boolean(e.OPENAI_MODEL_STT),
      realtime: Boolean(e.OPENAI_MODEL_REALTIME),
      audioEval: Boolean(e.OPENAI_MODEL_AUDIO_EVAL),
    },
    azure: Boolean(e.AZURE_SPEECH_KEY && e.AZURE_SPEECH_REGION),
    dailyBudgetUsd: e.DAILY_BUDGET_USD,
    bankBudgetUsd: e.BANK_BUDGET_USD,
    maxDailyBudgetUsd: e.MAX_DAILY_BUDGET_USD,
    maxBankBudgetUsd: e.MAX_BANK_BUDGET_USD,
    budgetTimezone: e.BUDGET_TIMEZONE,
  };
}
