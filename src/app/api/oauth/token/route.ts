import { connection } from "next/server";
import { oauthError } from "@/lib/oauth/core";
import { exchangeCode, refreshTokens } from "@/lib/oauth/store";
import { rateLimitByIp } from "@/lib/oauth/rate";

/** Token endpoint (public clients + PKCE): authorization_code and refresh_token grants. */
export async function POST(req: Request) {
  await connection();
  if (!(await rateLimitByIp(req, "oauth.token", 30))) return oauthError("too_many_requests", "Slow down.", 429);
  const type = req.headers.get("content-type") ?? "";
  const raw = type.includes("application/json") ? ((await req.json().catch(() => ({}))) as Record<string, string>) : Object.fromEntries(new URLSearchParams(await req.text()));
  const grant = raw.grant_type;
  const clientId = raw.client_id ?? "";
  const r =
    grant === "authorization_code"
      ? await exchangeCode({ code: raw.code ?? "", clientId, redirectUri: raw.redirect_uri ?? "", verifier: raw.code_verifier ?? "" })
      : grant === "refresh_token"
        ? await refreshTokens({ refreshToken: raw.refresh_token ?? "", clientId })
        : { ok: false as const, error: "unsupported_grant_type", description: "Use authorization_code or refresh_token." };
  if (!r.ok) return oauthError(r.error, r.description);
  return Response.json(r.tokens, { headers: { "Cache-Control": "no-store", Pragma: "no-cache", "Access-Control-Allow-Origin": "*" } });
}
export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "*" } });
}
