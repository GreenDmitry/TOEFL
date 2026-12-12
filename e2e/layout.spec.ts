import { expect, test } from "@playwright/test";
import { loginOk as login } from "./helpers";

test("responsive navigation + dark mode", async ({ page, isMobile }, info) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  const bottomBar = page.locator("nav.fixed");
  if (isMobile) {
    await expect(bottomBar).toBeVisible();
    await expect(page.locator("aside").first()).toBeHidden();
  } else {
    await expect(bottomBar).toBeHidden();
    await expect(page.locator("aside").first()).toBeVisible();
  }
  await page.screenshot({ path: `test-results/shots/dashboard-${info.project.name}-light.png`, fullPage: true });

  await page.goto("/settings");
  await page.getByRole("radio", { name: "dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload(); // persisted + applied before paint
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.screenshot({ path: `test-results/shots/dashboard-${info.project.name}-dark.png`, fullPage: true });
  await page.goto("/settings");
  await page.getByRole("radio", { name: "system" }).click();
});

test("iPhone: no screen is wider than the phone; More sheet reaches every section", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout");
  await page.setExtraHTTPHeaders({ "x-forwarded-host": "toefl-prep-git-main-a-rather-long-project-name.vercel.app", "x-forwarded-proto": "https" });
  await login(page);
  for (const path of ["/", "/practice", "/history", "/weak-spots", "/vocab", "/settings", "/exams"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const { vw, sw } = await page.evaluate(() => ({ vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth }));
    expect(sw, `${path} is wider than the screen`).toBeLessThanOrEqual(vw);
  }
  const tabs = page.getByRole("navigation", { name: "Main" }).last();
  await expect(tabs.getByRole("link", { name: "Words" })).toBeVisible();
  await tabs.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: "Weak spots" }).click();
  await expect(page).toHaveURL(/\/weak-spots$/);
  await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
});
