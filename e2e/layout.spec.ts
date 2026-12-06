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
