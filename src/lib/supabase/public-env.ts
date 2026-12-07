import { cleanEnv } from "@/lib/env-clean";

/**
 * Public (browser-safe) Supabase settings. The anon/publishable key is public by design; RLS protects data.
 * The literal process.env.NEXT_PUBLIC_* references are required so Next.js inlines them into the client bundle.
 */
export const SUPABASE_URL = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL)!;
export const SUPABASE_ANON_KEY = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;
