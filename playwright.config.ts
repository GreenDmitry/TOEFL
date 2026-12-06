import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against a production build (`npm run build` first) and the local
 * Supabase stack. Chromium only in this environment; the iPhone project
 * emulates the viewport/UA/touch, NOT real WebKit — verify on a device.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000",
    // Use a pre-installed Chromium when provided (e.g. cloud containers).
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "npm start",
    url: "http://127.0.0.1:3000/login",
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } } },
    { name: "iphone", use: { ...devices["iPhone 15"], browserName: "chromium" } },
  ],
});
