import "server-only";
import { z } from "zod";

/**
 * Server-only environment. Never import this from a Client Component.
 * Model names are read from env so they can be swapped (plan §1).
 */
const optional = z.string().trim().min(1).optional().catch(undefined);

const ServerEnv = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  OWNER_EMAIL: z.email().transform((e) => e.toLowerCase()),
  DAILY_BUDGET_USD: z.coerce.number().positive().default(3),
  /** IANA zone that defines "today" for the budget cap. */
  BUDGET_TIMEZONE: z.string().default("UTC"),

  OPENAI_API_KEY: optional,
  OPENAI_MODEL_GENERATE: optional,
  OPENAI_MODEL_SCORE: optional,
  OPENAI_MODEL_TTS: optional,
  OPENAI_MODEL_STT: optional,
  OPENAI_MODEL_REALTIME: optional,
  OPENAI_MODEL_AUDIO_EVAL: optional,
  AZURE_SPEECH_KEY: optional,
  AZURE_SPEECH_REGION: optional,
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = ServerEnv.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${fields}`);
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
      tts: Boolean(e.OPENAI_MODEL_TTS),
      stt: Boolean(e.OPENAI_MODEL_STT),
      realtime: Boolean(e.OPENAI_MODEL_REALTIME),
      audioEval: Boolean(e.OPENAI_MODEL_AUDIO_EVAL),
    },
    azure: Boolean(e.AZURE_SPEECH_KEY && e.AZURE_SPEECH_REGION),
    dailyBudgetUsd: e.DAILY_BUDGET_USD,
    budgetTimezone: e.BUDGET_TIMEZONE,
  };
}
