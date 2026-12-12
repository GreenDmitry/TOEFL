import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ACCESS_TTL_SEC, CODE_TTL_SEC, REFRESH_TTL_SEC, SCOPE, pkceMatches, randomToken, sha256, validMetadataUrl, validRedirectUri } from "./core";

export interface OAuthClient {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
}

const inSec = (s: number) => new Date(Date.now() + s * 1000).toISOString();

/** Dynamic Client Registration (RFC 7591). */
export async function registerClient(name: string, redirectUris: string[]): Promise<OAuthClient> {
  const client: OAuthClient = { client_id: `c_${randomToken(18)}`, client_name: name.slice(0, 80) || "AI assistant", redirect_uris: redirectUris };
  const { error } = await supabaseAdmin().from("oauth_clients").insert(client);
  if (error) throw error;
  return client;
}

/**
 * Looks a client up. A client_id that is an https URL is a Client ID Metadata
 * Document (the 2026 MCP spec): fetched once, validated and remembered.
 */
export async function getClient(clientId: string): Promise<OAuthClient | null> {
  const { data } = await supabaseAdmin().from("oauth_clients").select("client_id, client_name, redirect_uris").eq("client_id", clientId).maybeSingle();
  if (data) return data as OAuthClient;
  if (!validMetadataUrl(clientId)) return null;
  try {
    const res = await fetch(clientId, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > 20_000) return null;
    const doc = JSON.parse(text) as { client_id?: string; client_name?: string; redirect_uris?: string[] };
    if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length || !doc.redirect_uris.every(validRedirectUri))
      return null;
    const client: OAuthClient = { client_id: clientId, client_name: String(doc.client_name ?? new URL(clientId).host).slice(0, 80), redirect_uris: doc.redirect_uris };
    await supabaseAdmin().from("oauth_clients").upsert(client);
    return client;
  } catch {
    return null;
  }
}

export async function createCode(o: { clientId: string; ownerId: string; redirectUri: string; codeChallenge: string; resource: string | null }) {
  const code = randomToken();
  const { error } = await supabaseAdmin()
    .from("oauth_codes")
    .insert({
      code_hash: sha256(code),
      client_id: o.clientId,
      owner_id: o.ownerId,
      redirect_uri: o.redirectUri,
      code_challenge: o.codeChallenge,
      scope: SCOPE,
      resource: o.resource,
      expires_at: inSec(CODE_TTL_SEC),
    });
  if (error) throw error;
  return code;
}

async function issueTokens(clientId: string, ownerId: string) {
  const access = randomToken();
  const refresh = randomToken();
  const { error } = await supabaseAdmin()
    .from("oauth_tokens")
    .insert({
      client_id: clientId,
      owner_id: ownerId,
      access_hash: sha256(access),
      refresh_hash: sha256(refresh),
      scope: SCOPE,
      access_expires: inSec(ACCESS_TTL_SEC),
      refresh_expires: inSec(REFRESH_TTL_SEC),
    });
  if (error) throw error;
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_SEC, refresh_token: refresh, scope: SCOPE };
}

type Grant = { ok: true; tokens: Awaited<ReturnType<typeof issueTokens>> } | { ok: false; error: string; description: string };

/** authorization_code grant: one-time, unexpired, same client + redirect URI, PKCE verified. */
export async function exchangeCode(o: { code: string; clientId: string; redirectUri: string; verifier: string }): Promise<Grant> {
  const admin = supabaseAdmin();
  // mark used atomically: a code can be exchanged only once
  const { data: row } = await admin
    .from("oauth_codes")
    .update({ used: true })
    .eq("code_hash", sha256(o.code))
    .eq("used", false)
    .select("client_id, owner_id, redirect_uri, code_challenge, expires_at")
    .maybeSingle();
  if (!row) return { ok: false, error: "invalid_grant", description: "Unknown or already used code." };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, error: "invalid_grant", description: "Code expired." };
  if (row.client_id !== o.clientId || row.redirect_uri !== o.redirectUri)
    return { ok: false, error: "invalid_grant", description: "Client or redirect URI mismatch." };
  if (!pkceMatches(o.verifier, row.code_challenge)) return { ok: false, error: "invalid_grant", description: "PKCE verification failed." };
  return { ok: true, tokens: await issueTokens(row.client_id, row.owner_id) };
}

/** refresh_token grant with rotation: the old pair stops working. */
export async function refreshTokens(o: { refreshToken: string; clientId: string }): Promise<Grant> {
  const admin = supabaseAdmin();
  const { data: row } = await admin
    .from("oauth_tokens")
    .update({ revoked: true })
    .eq("refresh_hash", sha256(o.refreshToken))
    .eq("revoked", false)
    .select("client_id, owner_id, refresh_expires")
    .maybeSingle();
  if (!row) return { ok: false, error: "invalid_grant", description: "Unknown or revoked refresh token." };
  if (row.client_id !== o.clientId) return { ok: false, error: "invalid_grant", description: "Client mismatch." };
  if (new Date(row.refresh_expires).getTime() < Date.now()) return { ok: false, error: "invalid_grant", description: "Refresh token expired." };
  return { ok: true, tokens: await issueTokens(row.client_id, row.owner_id) };
}

/** Bearer token → owner (or null). Records when the assistant last used it. */
export async function verifyAccessToken(token: string): Promise<{ ownerId: string; clientId: string; expiresAt: number } | null> {
  const admin = supabaseAdmin();
  const { data: row } = await admin
    .from("oauth_tokens")
    .select("id, owner_id, client_id, access_expires, revoked")
    .eq("access_hash", sha256(token))
    .maybeSingle();
  if (!row || row.revoked || new Date(row.access_expires).getTime() < Date.now()) return null;
  void admin.from("oauth_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return { ownerId: row.owner_id, clientId: row.client_id, expiresAt: Math.floor(new Date(row.access_expires).getTime() / 1000) };
}

/** Connected assistants for Settings: one row per client with any active token. */
export async function listConnections(ownerId: string) {
  const { data } = await supabaseAdmin()
    .from("oauth_tokens")
    .select("client_id, created_at, last_used_at, refresh_expires, oauth_clients(client_name, redirect_uris)")
    .eq("owner_id", ownerId)
    .eq("revoked", false)
    .order("created_at", { ascending: false });
  const byClient = new Map<string, { client_id: string; name: string; connected_at: string; last_used_at: string | null }>();
  for (const r of data ?? []) {
    if (new Date(r.refresh_expires).getTime() < Date.now()) continue;
    const c = r.oauth_clients as unknown as { client_name: string } | null;
    const prev = byClient.get(r.client_id);
    const last = [prev?.last_used_at, r.last_used_at].filter(Boolean).sort().at(-1) ?? null;
    byClient.set(r.client_id, { client_id: r.client_id, name: c?.client_name ?? "AI assistant", connected_at: prev?.connected_at ?? r.created_at, last_used_at: last });
  }
  return [...byClient.values()];
}

export async function revokeClient(ownerId: string, clientId: string) {
  await supabaseAdmin().from("oauth_tokens").update({ revoked: true }).eq("owner_id", ownerId).eq("client_id", clientId);
}
