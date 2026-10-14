import { expect, type Page } from "@playwright/test";

export const SEED_PASSWORD = "GrainHubb!2026";

/** Signs in through the UI and waits until the role dashboard is shown. */
export async function loginAs(page: Page, email: string, dashboard: RegExp) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(dashboard);
}

/**
 * Clicks until the navigation actually happens. Tables re-render when a page hydrates on narrow
 * screens, so a click made in that window can hit a node that is about to be replaced.
 */
export async function clickUntilUrl(
  page: Page,
  click: () => Promise<void>,
  url: RegExp,
  timeout = 25_000,
) {
  await expect(async () => {
    await click();
    await expect(page).toHaveURL(url, { timeout: 3000 });
  }).toPass({ timeout });
}
