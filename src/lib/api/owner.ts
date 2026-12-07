/** Pure helpers shared by the proxy and the API guard (unit-tested). */
export const isOwnerEmail = (email: string | null | undefined, ownerEmail: string | null | undefined) =>
  Boolean(email && ownerEmail && email.trim().toLowerCase() === ownerEmail.trim().toLowerCase());

export type GuardDenial =
  | { status: 401; error: "unauthenticated" }
  | { status: 403; error: "forbidden" }
  | { status: 429; error: "rate_limited" }
  | { status: 429; error: "budget_exceeded"; scope?: string; spentUsd: number; budgetUsd: number };

export function denialFromRpc(r: {
  allowed: boolean;
  reason?: string;
  scope?: string;
  spent_usd?: number;
  budget_usd?: number;
}):
  | GuardDenial
  | null {
  if (r.allowed) return null;
  if (r.reason === "budget_exceeded")
    return {
      status: 429,
      error: "budget_exceeded",
      ...(r.scope ? { scope: r.scope } : {}),
      spentUsd: Number(r.spent_usd ?? 0),
      budgetUsd: Number(r.budget_usd ?? 0),
    };
  return { status: 429, error: "rate_limited" };
}
