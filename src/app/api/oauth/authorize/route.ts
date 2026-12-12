import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { hostOf } from "@/lib/oauth/core";
import { createCode, getClient } from "@/lib/oauth/store";
import { mcpUrl, originOf } from "@/lib/oauth/urls";

interface AuthzParams {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  resource?: string;
}

/** Checks an authorization request; errors are shown to the owner, never redirected to an unverified URI. */
async function check(p: AuthzParams, origin: string) {
  if (p.response_type !== "code") return { error: "Only the authorization-code flow is supported." };
  if (!p.client_id) return { error: "Missing client_id." };
  const client = await getClient(p.client_id);
  if (!client) return { error: "Unknown application. Remove the connector in your AI assistant and add it again." };
  if (!p.redirect_uri || !client.redirect_uris.includes(p.redirect_uri)) return { error: "The return address does not match this application's registration." };
  if (!p.code_challenge || p.code_challenge_method !== "S256") return { error: "PKCE (S256) is required." };
  if (p.resource && p.resource.replace(/\/$/, "") !== mcpUrl(origin)) return { error: "This request is for a different server." };
  return { client };
}

/** GET: describe the request for the consent screen (signed-in owner only). */
export const GET = guarded({ route: "oauth.authorize" }, async (req) => {
  const p = Object.fromEntries(new URL(req.url).searchParams) as AuthzParams;
  const r = await check(p, originOf(req));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ client_name: r.client!.client_name, redirect_host: hostOf(p.redirect_uri!) });
});

/** POST: the owner pressed Allow or Deny → where to send the browser next. */
export const POST = guarded({ route: "oauth.authorize", rateLimit: { limit: 20, windowSec: 60 } }, async (req, { user }) => {
  const body = (await req.json().catch(() => ({}))) as AuthzParams & { decision?: "allow" | "deny" };
  const r = await check(body, originOf(req));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  const back = new URL(body.redirect_uri!);
  if (body.state) back.searchParams.set("state", body.state);
  if (body.decision !== "allow") {
    back.searchParams.set("error", "access_denied");
    return NextResponse.json({ redirect: back.toString() });
  }
  const code = await createCode({
    clientId: r.client!.client_id,
    ownerId: user.id,
    redirectUri: body.redirect_uri!,
    codeChallenge: body.code_challenge!,
    resource: body.resource ?? null,
  });
  back.searchParams.set("code", code);
  back.searchParams.set("iss", originOf(req));
  return NextResponse.json({ redirect: back.toString() });
});
