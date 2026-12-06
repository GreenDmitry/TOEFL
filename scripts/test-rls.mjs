// RLS / privilege checks against the local Supabase stack.
//   npm run db:test   (needs `supabase start` and the owner created)
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const OWNER_PW = process.env.OWNER_PASSWORD ?? "local-dev-password-1";
const STRANGER = { email: "stranger@example.test", password: "stranger-password-1" };

async function signedIn(email, password) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { c, user: data.user };
}

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed++;
  console.log("  ✓", name);
};

// Setup: a second, non-owner account (only possible via the admin API: sign-ups are off).
const { data: list } = await admin.auth.admin.listUsers();
let stranger = list.users.find((u) => u.email === STRANGER.email);
if (!stranger) stranger = (await admin.auth.admin.createUser({ ...STRANGER, email_confirm: true })).data.user;

const owner = await signedIn(process.env.OWNER_EMAIL, OWNER_PW);
const other = await signedIn(STRANGER.email, STRANGER.password);
const anon = createClient(URL, ANON, { auth: { persistSession: false } });

const { data: item, error: itemErr } = await owner.c
  .from("items")
  .insert({ section: "reading", task_type: "complete_the_words", cefr_level: "C1", content: { test: true } })
  .select()
  .single();
assert.ifError(itemErr);

try {
  await check("public sign-up is disabled", async () => {
    const { error } = await anon.auth.signUp({ email: "new@example.test", password: "whatever-123456" });
    assert.ok(error, "sign-up should fail");
  });
  await check("owner reads own profile + item", async () => {
    const { data: p } = await owner.c.from("profiles").select("*");
    assert.equal(p.length, 1);
    const { data: i } = await owner.c.from("items").select("id").eq("id", item.id);
    assert.equal(i.length, 1);
  });
  await check("owner_id defaults to auth.uid()", async () => assert.equal(item.owner_id, owner.user.id));
  await check("anon sees nothing", async () => {
    for (const t of ["profiles", "items", "attempts", "usage_log"]) {
      const { data } = await anon.from(t).select("*");
      assert.equal((data ?? []).length, 0, t);
    }
  });
  await check("another user cannot read the owner's rows", async () => {
    const { data } = await other.c.from("items").select("id");
    assert.equal(data.length, 0);
    const { data: p } = await other.c.from("profiles").select("id").eq("id", owner.user.id);
    assert.equal(p.length, 0);
  });
  await check("another user cannot insert rows as the owner", async () => {
    const { error } = await other.c
      .from("items")
      .insert({ owner_id: owner.user.id, section: "reading", task_type: "x", cefr_level: "C1", content: {} });
    assert.ok(error);
  });
  await check("owner cannot write usage_log (server-only)", async () => {
    const { error } = await owner.c.from("usage_log").insert({ owner_id: owner.user.id, route: "x", cost_usd: -100 });
    assert.ok(error);
    const { error: delErr, count } = await owner.c.from("usage_log").delete({ count: "exact" }).neq("route", "");
    assert.ok(delErr || count === 0);
  });
  await check("owner cannot call api_guard or read api_requests", async () => {
    const { error } = await owner.c.rpc("api_guard", {
      p_owner: owner.user.id, p_route: "x", p_limit: 1, p_window_seconds: 1, p_budget_usd: 1,
    });
    assert.ok(error);
    const { error: e2 } = await owner.c.from("api_requests").select("*");
    assert.ok(e2);
  });
  await check("audio storage is owner-folder scoped", async () => {
    const path = `${owner.user.id}/rls-test.txt`;
    const up = await owner.c.storage.from("audio").upload(path, new Blob(["hi"]), { upsert: true });
    assert.ifError(up.error);
    const theirs = await other.c.storage.from("audio").download(path);
    assert.ok(theirs.error, "stranger must not download");
    const wrongFolder = await owner.c.storage.from("audio").upload(`${stranger.id}/x.txt`, new Blob(["x"]));
    assert.ok(wrongFolder.error, "owner must not write outside own folder");
    await owner.c.storage.from("audio").remove([path]);
  });
  await check("api_guard enforces budget (service role)", async () => {
    const { data } = await admin.rpc("api_guard", {
      p_owner: owner.user.id, p_route: "rls-test", p_limit: 100, p_window_seconds: 60,
      p_budget_usd: 0.000001, p_estimate_usd: 0.01,
    });
    assert.equal(data.allowed, false);
    assert.equal(data.reason, "budget_exceeded");
  });
  await check("api_guard enforces rate limit (service role)", async () => {
    const call = () => admin.rpc("api_guard", {
      p_owner: owner.user.id, p_route: "rls-rate-test", p_limit: 2, p_window_seconds: 60, p_budget_usd: null,
    });
    assert.equal((await call()).data.allowed, true);
    assert.equal((await call()).data.allowed, true);
    const third = (await call()).data;
    assert.equal(third.allowed, false);
    assert.equal(third.reason, "rate_limited");
  });
} finally {
  await admin.from("items").delete().eq("id", item.id);
  await admin.from("api_requests").delete().like("route", "rls-%");
}
console.log(`\nRLS checks passed: ${passed}`);
