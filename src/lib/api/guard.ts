import "server-only";
import { connection, NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";
import type { UsageInput } from "@config/pricing";
import { checkBudget, recordUsage, type BudgetScope } from "@/lib/ai/budget";
import { isOwnerEmail, type GuardDenial } from "./owner";

export interface GuardOptions {
  /** Stable route id used for rate limiting and usage_log. */
  route: string;
  /** Requests per window (default: 60/min for free routes, 20/min for paid). */
  rateLimit?: { limit: number; windowSec: number };
  /**
   * Paid route: checked against the scope's cap before the handler runs
   * (daily → DAILY_BUDGET_USD per day, bank → BANK_BUDGET_USD per month).
   * `estimateUsd` is the worst-case cost of one call, so a call that would
   * cross the cap is refused up front.
   */
  paid?: { estimateUsd: number; scope?: BudgetScope };
}

export interface GuardContext {
  user: User;
  /** Budget scope of this route (daily unless the route says otherwise). */
  scope: BudgetScope;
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
    const scope: BudgetScope = opts.paid?.scope ?? "daily";
    const denial = await checkBudget({
      ownerId: user.id,
      route: opts.route,
      scope: opts.paid ? scope : null,
      estimateUsd: opts.paid?.estimateUsd,
      rateLimit: rl,
    });
    if (denial) return NextResponse.json(denial, { status: denial.status });

    const ctx: GuardContext = {
      user,
      scope,
      recordUsage: (u) => recordUsage({ ...u, ownerId: user.id, route: u.route ?? opts.route, scope }),
    };

    try {
      return await handler(req, ctx, route);
    } catch (e) {
      console.error(`[${opts.route}]`, e);
      const provider = providerError(e);
      if (provider) return NextResponse.json(provider.body, { status: provider.status });
      return NextResponse.json({ error: "internal_error" }, { status: 500 });
    }
  };
}

/**
 * OpenAI account problems, turned into a message the owner can act on
 * (instead of a bare "internal_error"). Only codes and our own text go to the client.
 */
export function providerError(e: unknown): { status: number; body: { error: string; message: string } } | null {
  const err = e as { status?: number; code?: string | null; error?: { code?: string | null } } | null;
  if (!err || typeof err !== "object") return null;
  const code = err.code ?? err.error?.code ?? "";
  if (code === "api_key_spend_limit_exceeded" || code === "insufficient_quota" || code === "billing_hard_limit_reached")
    return {
      status: 402,
      body: {
        error: "openai_quota_exceeded",
        message: "The OpenAI spend limit is reached — raise it at platform.openai.com (API keys → spend limit, or Billing), then try again.",
      },
    };
  if (err.status === 429)
    return { status: 429, body: { error: "openai_rate_limited", message: "OpenAI is rate-limiting requests right now — wait a minute and try again." } };
  if (err.status === 401)
    return { status: 502, body: { error: "openai_auth_failed", message: "The OpenAI API key was rejected — check OPENAI_API_KEY in the server settings." } };
  return null;
}
