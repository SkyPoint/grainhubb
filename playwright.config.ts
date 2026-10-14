import { readFileSync } from "node:fs";
import { parse } from "dotenv";

// Expose ONLY the cron secret to tests (loading all of .env would set NODE_ENV=development
// and break the production build the web server runs).
try {
  const env = parse(readFileSync(".env"));
  process.env.CRON_SECRET ??= env["CRON_SECRET"];
  process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET ??= env["PAYMENT_PROVIDER_WEBHOOK_SECRET"];
} catch {
  /* no .env (CI sets CRON_SECRET directly) */
}
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: true,
  // The suite shares one Postgres and one Next server; too many workers makes hydration races flaky.
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", trace: "on-first-retry" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run build && npm run start",
        url: "http://localhost:3000",
        reuseExistingServer: false,
        env: {
          RATE_LIMIT_DISABLED: "1",
          DEV_LAB_ENABLED: "1",
          PAYMENT_ALLOW_MOCK_IN_PRODUCTION: "1",
          // Real SMTP delivery, but into the local Mailpit inbox - never a real mailbox.
          EMAIL_SMTP_HOST: "localhost",
          EMAIL_SMTP_PORT: "1025",
          EMAIL_SMTP_USER: "",
          EMAIL_SMTP_PASSWORD: "",
        },
        timeout: 300_000,
      },
});
