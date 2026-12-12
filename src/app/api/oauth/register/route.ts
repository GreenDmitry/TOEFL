import { connection } from "next/server";
import { z } from "zod";
import { oauthError, validRedirectUri } from "@/lib/oauth/core";
import { registerClient } from "@/lib/oauth/store";
import { rateLimitByIp } from "@/lib/oauth/rate";

const Body = z.object({
  client_name: z.string().max(200).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
});

/** Dynamic Client Registration (RFC 7591): public, rate-limited; registering grants nothing by itself. */
export async function POST(req: Request) {
  await connection();
  if (!(await rateLimitByIp(req, "oauth.register", 10))) return oauthError("too_many_requests", "Slow down.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return oauthError("invalid_client_metadata", "redirect_uris is required.");
  if (!parsed.data.redirect_uris.every(validRedirectUri)) return oauthError("invalid_redirect_uri", "Redirect URIs must be https.");
  const c = await registerClient(parsed.data.client_name ?? "AI assistant", parsed.data.redirect_uris);
  return Response.json(
    {
      client_id: c.client_id,
      client_name: c.client_name,
      redirect_uris: c.redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } },
  );
}
export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "*" } });
}
