import "server-only";
import { connection, NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { startOfDayInTz } from "@/lib/time";
import { computeCostUsd, type UsageInput } from "@config/pricing";
import { denialFromRpc, isOwnerEmail, type GuardDenial } from "./owner";

export interface GuardOptions {
  /** Stable route id used for rate limiting and usage_log. */
  route: string;
  /** Requests per window (default: 60/min for free routes, 20/min for paid). */
  rateLimit?: { limit: number; windowSec: number };
  /**
   * Paid route: checked against DAILY_BUDGET_USD before the handler runs.
   * `estimateUsd` is the worst-case cost of one call, so a call that would
   * cross the cap is refused up front.
   */
  paid?: { estimateUsd: number };
}

export interface GuardContext {
  user: User;
  /** Record a paid call in usage_log; returns the computed cost. */
  recordUsage: (u: UsageInput & { route?: string }) => Promise<number>;
}

type RouteParams = { params: Promise<Record<string, string | string[]>> };
type Handler = (req: NextRequest, ctx: GuardContext, route: RouteParams) => Promise<Response>;

export const deny = (d: GuardDenial) => NextResponse.json(d, { status: d.status });

/**
 * Wraps a Route Handler: owner-only session check → rate limit → daily
 * budget cap → handler. Every /api/* route must be wrapped (plan §1).
 */
export function guarded(opts: GuardOptions, handler: Handler) {
  const inner = guardedInner(opts, handler);
  return async (req: NextRequest, route: RouteParams): Promise<Response> => {
    // Always request-time: never prerender a guarded route at build (Cache Components).
    await connection();
    try {
      return await inner(req, route);
    } catch (e) {
      // Anything unexpected in the guard itself: fail closed with JSON, never an invalid response.
      console.error(`[${opts.route}] guard error`, e);
      return NextResponse.json({ error: "internal_error" }, { status: 500 });
    }
  };
}

function guardedInner(opts: GuardOptions, handler: Handler) {
  return async (req: NextRequest, route: RouteParams): Promise<Response> => {
    let env: ReturnType<typeof serverEnv>;
    try {
      env = serverEnv();
    } catch (e) {
      console.error(e);
      return NextResponse.json({ error: "server_misconfigured" }, { status: 500 }); // details only in server logs
    }

    // 1. Session (verified against the Auth server, not just the cookie).
    const supabase = await supabaseServer();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return deny({ status: 401, error: "unauthenticated" });

    // 2. Owner only.
    if (!isOwnerEmail(user.email, env.OWNER_EMAIL)) return deny({ status: 403, error: "forbidden" });

    // 3. Rate limit + budget, atomically in Postgres.
    const rl = opts.rateLimit ?? (opts.paid ? { limit: 20, windowSec: 60 } : { limit: 60, windowSec: 60 });
    const { data, error } = await supabaseAdmin().rpc("api_guard", {
      p_owner: user.id,
      p_route: opts.route,
      p_limit: rl.limit,
      p_window_seconds: rl.windowSec,
      p_budget_usd: opts.paid ? env.DAILY_BUDGET_USD : null,
      p_estimate_usd: opts.paid?.estimateUsd ?? 0,
      p_day_start: startOfDayInTz(env.BUDGET_TIMEZONE).toISOString(),
    });
    if (error) {
      console.error("api_guard failed", error);
      // Fail closed: no guard, no paid call.
      return NextResponse.json({ error: "guard_unavailable" }, { status: 503 });
    }
    const denial = denialFromRpc(data);
    if (denial) return deny(denial);

    const ctx: GuardContext = {
      user,
      recordUsage: async (u) => {
        const cost = computeCostUsd(u);
        const { error: insErr } = await supabaseAdmin()
          .from("usage_log")
          .insert({
            owner_id: user.id,
            route: u.route ?? opts.route,
            model: u.model ?? null,
            input_tokens: u.inputTokens ?? 0,
            output_tokens: u.outputTokens ?? 0,
            audio_seconds: u.audioSeconds ?? 0,
            cost_usd: cost,
          });
        if (insErr) console.error("usage_log insert failed", insErr);
        return cost;
      },
    };

    try {
      return await handler(req, ctx, route);
    } catch (e) {
      console.error(`[${opts.route}]`, e);
      return NextResponse.json({ error: "internal_error" }, { status: 500 });
    }
  };
}
