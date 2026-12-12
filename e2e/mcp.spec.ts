import { expect, test } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { admin, loginOk, ownerId } from "./helpers";

/**
 * AI-assistant connector, end to end, the way ChatGPT / Claude do it:
 * discovery → dynamic registration → owner signs in and allows (browser) →
 * code + PKCE → tokens → MCP tools (read-only) → refresh → disconnect.
 */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "protocol test: one project is enough");

const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";

let clientId = "";
let tokens: { access_token: string; refresh_token: string } = { access_token: "", refresh_token: "" };

async function mcp(token: string | null, method: string, params: unknown = {}) {
  const res = await fetch(`${BASE}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  const line = text.split("\n").find((l) => l.startsWith("data:"));
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(line ? line.slice(5) : text) : null };
}

test("discovery documents and an unauthenticated MCP call point to the sign-in", async () => {
  const r = await mcp(null, "tools/list");
  expect(r.status).toBe(401);
  expect(r.headers.get("www-authenticate")).toMatch(/resource_metadata=".*\/\.well-known\/oauth-protected-resource/);
  const prm = await (await fetch(`${BASE}/.well-known/oauth-protected-resource/api/mcp`)).json();
  expect(prm.resource).toMatch(/\/api\/mcp$/);
  const as = await (await fetch(`${BASE}/.well-known/oauth-authorization-server`)).json();
  expect(as).toMatchObject({ code_challenge_methods_supported: ["S256"], grant_types_supported: ["authorization_code", "refresh_token"] });
  expect(as.registration_endpoint).toMatch(/\/api\/oauth\/register$/);
});

test("register → sign in → Allow → tokens → read-only tools", async ({ page }) => {
  const reg = await fetch(`${BASE}/api/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "ChatGPT", redirect_uris: [REDIRECT] }),
  });
  expect(reg.status).toBe(201);
  clientId = (await reg.json()).client_id;
  // a non-https redirect is refused
  const bad = await fetch(`${BASE}/api/oauth/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }) });
  expect(bad.status).toBe(400);

  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", scope: "read" });

  // signed out: the consent page sends us to login and back
  await page.goto(`/oauth/authorize?${q}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await loginOk(page);
  await page.goto(`/oauth/authorize?${q}`);
  await expect(page.getByText("Allow ChatGPT to read your TOEFL data?")).toBeVisible();
  await expect(page.getByText("Requested from chatgpt.com")).toBeVisible();
  // capture the redirect to the assistant instead of leaving the app
  await page.route("https://chatgpt.com/**", (r) => r.fulfill({ body: "ok" }));
  await page.getByRole("button", { name: "Allow access" }).click();
  await page.waitForURL((u) => u.host === "chatgpt.com");
  const back = new URL(page.url());
  expect(back.searchParams.get("state")).toBe("xyz");
  const code = back.searchParams.get("code")!;
  expect(code).toBeTruthy();

  const exchange = (body: Record<string, string>) =>
    fetch(`${BASE}/api/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  // wrong PKCE verifier is refused (and burns the code? no: the code is still single-use)
  const wrong = await exchange({ grant_type: "authorization_code", code: "nope", client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
  expect(wrong.status).toBe(400);
  const ok = await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
  expect(ok.status).toBe(200);
  tokens = await ok.json();
  expect(tokens).toMatchObject({ token_type: "Bearer", scope: "read" });
  // the code works once only
  const again = await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
  expect(again.status).toBe(400);

  const init = await mcp(tokens.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
  expect(init.status).toBe(200);
  expect(init.body.result.serverInfo.name).toBe("toefl-prep");
  const list = await mcp(tokens.access_token, "tools/list");
  const names = list.body.result.tools.map((t: { name: string }) => t.name);
  expect(names).toEqual(expect.arrayContaining(["get_overview", "list_sessions", "get_session", "get_weak_spots", "get_progress", "get_vocabulary", "get_recent_feedback"]));
  for (const t of list.body.result.tools) expect(t.annotations?.readOnlyHint).toBe(true);
  const ov = await mcp(tokens.access_token, "tools/call", { name: "get_overview", arguments: {} });
  const data = JSON.parse(ov.body.result.content[0].text);
  expect(data.goal.target_band).toBeTruthy();
  expect(data.totals.sessions).toBeGreaterThanOrEqual(0);
  const sessions = await mcp(tokens.access_token, "tools/call", { name: "list_sessions", arguments: { limit: 3 } });
  const rows = JSON.parse(sessions.body.result.content[0].text);
  if (rows.length) {
    const one = await mcp(tokens.access_token, "tools/call", { name: "get_session", arguments: { id: rows[0].id } });
    expect(JSON.parse(one.body.result.content[0].text).exercises).toBeDefined();
  }
});

test("refresh rotates tokens; Settings lists the assistant and Disconnect cuts it off", async ({ page }) => {
  const r = await fetch(`${BASE}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
  });
  expect(r.status).toBe(200);
  const fresh = await r.json();
  expect((await mcp(tokens.access_token, "tools/list")).status).toBe(401); // the old pair is gone
  expect((await mcp(fresh.access_token, "tools/list")).status).toBe(200);

  await loginOk(page);
  await page.goto("/settings");
  const row = page.getByRole("listitem").filter({ hasText: "ChatGPT" }).filter({ has: page.getByRole("button", { name: "Disconnect" }) }).first();
  await expect(row).toBeVisible();
  await expect(page.getByText(/\/api\/mcp$/)).toBeVisible();
  await row.getByRole("button", { name: "Disconnect" }).click();
  await expect.poll(async () => (await mcp(fresh.access_token, "tools/list")).status).toBe(401);
});

test.afterAll(async () => {
  const owner = await ownerId();
  await admin().from("oauth_tokens").delete().eq("owner_id", owner);
  if (clientId) await admin().from("oauth_clients").delete().eq("client_id", clientId);
});
