import { expect, test } from "@playwright/test";
import { admin, OWNER, ownerId, sessionCookie, STRANGER } from "./helpers";

test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "API checks are viewport-independent");

test("unauthenticated API calls are rejected", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/health"],
    ["GET", "/api/usage"],
    ["POST", "/api/ai/ping"],
    ["POST", "/api/azure/token"],
  ] as const) {
    const r = await request.fetch(url, { method });
    expect(r.status(), url).toBe(401);
  }
});

test("forged / garbage session cookie is rejected", async ({ request }) => {
  const r = await request.get("/api/health", { headers: { cookie: "sb-127-auth-token=base64-eyJmb28iOiJiYXIifQ" } });
  expect(r.status()).toBe(401);
});

test("signed-in non-owner gets 403", async ({ request }) => {
  const cookie = await sessionCookie(STRANGER.email, STRANGER.password);
  const r = await request.get("/api/health", { headers: { cookie } });
  expect(r.status()).toBe(403);
});

test("owner gets 200 and never sees secrets", async ({ request }) => {
  const cookie = await sessionCookie(OWNER.email, OWNER.password);
  const r = await request.get("/api/health", { headers: { cookie } });
  expect(r.status()).toBe(200);
  const body = await r.text();
  expect(body).not.toContain(process.env.SUPABASE_SERVICE_ROLE_KEY!);
  expect(JSON.parse(body).config.dailyBudgetUsd).toBe(3);
});

test("daily budget cap blocks paid calls", async ({ request }) => {
  const cookie = await sessionCookie(OWNER.email, OWNER.password);
  const id = await ownerId();
  const a = admin();
  // Spend the whole budget for today.
  const { data: row, error } = await a
    .from("usage_log")
    .insert({ owner_id: id, route: "e2e.seed", model: "e2e", cost_usd: 3.0 })
    .select()
    .single();
  expect(error).toBeNull();
  try {
    const r = await request.post("/api/ai/ping", { headers: { cookie } });
    expect(r.status()).toBe(429);
    expect(await r.json()).toMatchObject({ error: "budget_exceeded", budgetUsd: 3 });

    const usage = await (await request.get("/api/usage", { headers: { cookie } })).json();
    expect(usage.todayUsd).toBeGreaterThanOrEqual(3);
    expect(usage.remainingTodayUsd).toBe(0);
  } finally {
    await a.from("usage_log").delete().eq("id", row!.id);
  }
  // Under the cap the guard lets the call through (503 here = no OpenAI key configured locally).
  const ok = await request.post("/api/ai/ping", { headers: { cookie } });
  expect([200, 503]).toContain(ok.status());
});

test("in-app limits apply immediately and never exceed the env ceiling", async ({ request }) => {
  const cookie = await sessionCookie(OWNER.email, OWNER.password);
  const id = await ownerId();
  const a = admin();
  try {
    // 0 pauses all paid calls of that kind
    await a.from("profiles").update({ daily_budget_usd: 0 }).eq("id", id);
    const paused = await request.post("/api/ai/ping", { headers: { cookie } });
    expect(paused.status()).toBe(429);
    expect(await paused.json()).toMatchObject({ error: "budget_exceeded", budgetUsd: 0 });

    // a value above MAX_DAILY_BUDGET_USD (default 10) is clamped to the ceiling
    await a.from("profiles").update({ daily_budget_usd: 1000, bank_budget_usd: 1000 }).eq("id", id);
    const usage = await (await request.get("/api/usage", { headers: { cookie } })).json();
    expect(usage.dailyBudgetUsd).toBe(10);
    expect(usage.bankBudgetUsd).toBe(50);
  } finally {
    await a.from("profiles").update({ daily_budget_usd: null, bank_budget_usd: null }).eq("id", id);
  }
});

test("bank fills stop at the target on the server, without any AI call", async ({ request }) => {
  const cookie = await sessionCookie(OWNER.email, OWNER.password);
  const id = await ownerId();
  const a = admin();
  const rows = Array.from({ length: 20 }, () => ({
    owner_id: id,
    section: "writing",
    task_type: "write_email",
    cefr_level: "C2",
    content: { e2e: true },
    status: "validated",
    topic: "e2e-target",
  }));
  await a.from("items").insert(rows);
  try {
    const before = (await a.from("usage_log").select("id", { count: "exact", head: true })).count;
    const r = await request.post("/api/admin/generate-batch", { headers: { cookie }, data: { taskType: "write_email", level: "C2" } });
    expect(r.status()).toBe(200);
    expect(await r.json()).toMatchObject({ status: "skipped", reason: "target_reached" });
    const after = (await a.from("usage_log").select("id", { count: "exact", head: true })).count;
    expect(after).toBe(before); // nothing was paid for
  } finally {
    await a.from("items").delete().eq("topic", "e2e-target");
  }
});

test("rate limit returns 429 after the per-route limit", async ({ request }) => {
  const cookie = await sessionCookie(OWNER.email, OWNER.password);
  await admin().from("api_requests").delete().eq("route", "azure.token");
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push((await request.post("/api/azure/token", { headers: { cookie } })).status());
  expect(statuses.slice(0, 10).every((s) => s !== 429)).toBe(true); // 503: Azure not configured locally
  expect(statuses[10]).toBe(429);
  await admin().from("api_requests").delete().eq("route", "azure.token");
});
