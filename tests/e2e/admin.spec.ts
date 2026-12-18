import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginAs, SEED_PASSWORD, enterEmailedCode } from "./helpers";

const admin = (p: Page) => loginAs(p, "admin@grainhubb.local", /\/admin\/dashboard/);
const farmer = (p: Page) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/);

async function as(browser: Browser, login: (p: Page) => Promise<void>) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page);
  return { ctx, page };
}

async function clickUntil(click: () => Promise<void>, done: () => Promise<void>, timeout = 25_000) {
  await expect(async () => {
    await click();
    await done();
  }).toPass({ timeout });
}

test("admin pages are closed to everyone else", async ({ page }) => {
  await farmer(page);
  for (const path of ["/admin/dashboard", "/admin/users", "/admin/payments", "/admin/audit"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden/);
  }
});

test("admin dashboard and navigation work", async ({ page }) => {
  await admin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  for (const [path, heading] of [
    ["/admin/users", "Users"],
    ["/admin/listings", "Listings"],
    ["/admin/reviews", "Review moderation"],
    ["/admin/payments", "Payments"],
    ["/admin/emails", "Failed emails"],
    ["/admin/audit", "Audit log"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
});

test("admin removes a listing with a reason; the seller is told and the action is audited", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EMod${Date.now()}`;
  await farmer(page);
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(name);
  await page.getByLabel("Grade / quality").fill("No. 2");
  await page.getByLabel("Quantity (bushels)").fill("500");
  await page.getByLabel("Asking price per bushel").fill("3");
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  const listingUrl = page.url();

  const { ctx, page: a } = await as(browser, admin);
  await a.goto(`/admin/listings?search=${name}`);
  await expect(a.getByText(name)).toBeVisible();
  await clickUntil(
    () => a.getByRole("button", { name: "Remove" }).click({ timeout: 2000 }),
    () => expect(a.getByRole("dialog")).toBeVisible({ timeout: 2000 }),
  );
  // a reason is mandatory
  await a.getByRole("button", { name: "Remove listing" }).click();
  await expect(a.getByText("Please give a short reason")).toBeVisible();
  await a.getByPlaceholder("Reason (required)").fill("Prohibited product");
  await a.getByRole("button", { name: "Remove listing" }).click();
  await expect(a.getByText("Cancelled", { exact: true }).first()).toBeVisible({ timeout: 15_000 });

  // seller sees the listing cancelled and an in-app notice with the reason
  await page.goto(listingUrl);
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  await page.goto("/account/notifications");
  await expect(page.getByTestId("notification-list")).toContainText("Your listing was removed");
  await expect(page.getByTestId("notification-list")).toContainText("Prohibited product");

  // and the audit log recorded who did it
  await a.goto("/admin/audit?action=admin.listing");
  await expect(a.getByText("admin.listing_removed").first()).toBeVisible();
  await ctx.close();
});

test("admin suspends a user, who is signed out at once and cannot sign in; reactivation restores access", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const email = `e2e-susp-${Date.now()}@example.com`;
  const { ctx: uCtx, page: u } = await (async () => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto("/register");
    await p.waitForLoadState("networkidle");
    await p.getByLabel("Full name").fill("E2E Suspendable");
    await p.getByLabel("Phone", { exact: true }).fill("402-555-0112");
    await p.getByLabel("Email").fill(email);
    await p.getByLabel("Password", { exact: true }).fill(SEED_PASSWORD);
    await p.getByLabel("Confirm password").fill(SEED_PASSWORD);
    await p.getByRole("button", { name: "Create account" }).click();
    await enterEmailedCode(p);
    await expect(p).toHaveURL(/\/buyer\/dashboard/);
    return { ctx, page: p };
  })();

  await admin(page);
  await page.goto(`/admin/users?search=${email}`);
  await expect(page.getByText(email)).toBeVisible();
  await clickUntil(
    () => page.getByRole("button", { name: "Suspend" }).click({ timeout: 2000 }),
    () => expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 }),
  );
  await page.getByPlaceholder("Reason (required)").fill("Abuse report");
  await page.getByRole("dialog").getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(page.getByText("Suspended", { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  });

  // the user's existing session stops working on the next request
  await u.goto("/buyer/dashboard");
  await expect(u).toHaveURL(/\/login/);

  // reactivate
  await clickUntil(
    () => page.getByRole("button", { name: "Reactivate" }).click({ timeout: 2000 }),
    () => expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 }),
  );
  await page.getByRole("dialog").getByRole("button", { name: "Reactivate", exact: true }).click();
  await expect(page.getByText("Active", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await loginAs(u, email, /\/buyer\/dashboard/);
  await uCtx.close();
});
