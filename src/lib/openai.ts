import "server-only";
import OpenAI from "openai";
import { serverEnv } from "@/lib/env";

let client: OpenAI | null = null;

export function openai(): OpenAI | null {
  const env = serverEnv();
  if (!env.OPENAI_API_KEY) return null;
  if (!client) client = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  return client;
}
