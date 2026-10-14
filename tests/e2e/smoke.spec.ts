import { test, expect } from "@playwright/test";

test("landing page renders brand and tagline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /grain moves forward/i })).toBeVisible();
  await expect(page.getByAltText("GrainHubb")).toBeVisible();
});
