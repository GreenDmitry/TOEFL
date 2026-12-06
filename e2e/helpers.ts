import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

export const OWNER = { email: process.env.OWNER_EMAIL!, password: process.env.OWNER_PASSWORD ?? "local-dev-password-1" };
export const STRANGER = { email: "stranger@example.test", password: "stranger-password-1" };

export const admin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

/** Signs in with @supabase/ssr and returns the auth cookies as a Cookie header. */
export async function sessionCookie(email: string, password: string): Promise<string> {
  const jar = new Map<string, string>();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

export async function login(page: Page, email = OWNER.email, password = OWNER.password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs in as the owner and waits until the app has left /login. */
export async function loginOk(page: Page) {
  await login(page);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

export async function ownerId(): Promise<string> {
  const { data } = await admin().from("profiles").select("id").eq("email", OWNER.email).single();
  return data!.id;
}
