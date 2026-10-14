import { test, expect } from "@playwright/test";

test("landing page renders brand and tagline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /buy, sell and ship grain/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "GrainHubb home" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Farmer", exact: true })).toHaveAttribute(
    "href",
    "/register?role=farmer",
  );
});
