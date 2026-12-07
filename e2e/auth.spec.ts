import { expect, test } from "@playwright/test";
import { admin, login, loginOk, OWNER, STRANGER } from "./helpers";

test.beforeAll(async () => {
  const a = admin();
  const { data } = await a.auth.admin.listUsers();
  if (!data.users.find((u) => u.email === STRANGER.email))
    await a.auth.admin.createUser({ ...STRANGER, email_confirm: true });
});

test("signed-out visitor is sent to /login", async ({ page }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=%2Fsettings/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("wrong password shows an error", async ({ page }) => {
  await login(page, OWNER.email, "definitely-wrong-pw");
  await expect(page.getByTestId("login-error")).toHaveText("Wrong email or password.");
});

test("owner signs in, sees dashboard, can sign out", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Reading", { exact: true })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByText(OWNER.email)).toBeVisible();
  await expect(page.getByText("Model: generate")).toBeVisible(); // /api/health succeeded
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("non-owner account is refused even with valid credentials", async ({ page }) => {
  await login(page, STRANGER.email, STRANGER.password);
  await expect(page).toHaveURL(/error=not_owner/);
  await expect(page.getByTestId("login-error")).toContainText("not allowed");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("settings persist (profile row, RLS)", async ({ page }) => {
  await loginOk(page);
  await page.goto("/settings");
  await page.getByLabel("Exam date").fill("2027-02-15");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/days to go · 2027-02-15/)).toBeVisible();
});
