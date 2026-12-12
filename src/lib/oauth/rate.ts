import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sha256 } from "./core";

/** Per-IP limit for the public OAuth endpoints (requests per minute), stored in api_requests. */
export async function rateLimitByIp(req: Request, route: string, perMinute: number): Promise<boolean> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
  const key = `${route}:${sha256(ip).slice(0, 16)}`;
  const db = supabaseAdmin();
  const { count } = await db
    .from("api_requests")
    .select("id", { count: "exact", head: true })
    .eq("route", key)
    .gte("created_at", new Date(Date.now() - 60_000).toISOString());
  if ((count ?? 0) >= perMinute) return false;
  await db.from("api_requests").insert({ route: key });
  return true;
}
