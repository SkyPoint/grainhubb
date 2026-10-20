import { test, expect } from "@playwright/test";

test("landing page renders brand and tagline", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /the smarter way to trade grain/i }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "GrainHubb home" }).first()).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Footer" })
      .getByRole("link", { name: "Farmer", exact: true }),
  ).toHaveAttribute("href", "/register?role=farmer");
});
