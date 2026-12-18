import { expect, test, type Browser, type Page } from "@playwright/test";
import { clickUntilUrl, loginAs, enterEmailedCode } from "./helpers";

const farmer = (p: Page) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (p: Page) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const admin = (p: Page) => loginAs(p, "admin@grainhubb.local", /\/admin\/dashboard/);

async function as(browser: Browser, login: (p: Page) => Promise<void>) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page);
  return { ctx, page };
}

async function createListing(page: Page, commodity: string, qty = "1000", price = "5") {
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(commodity);
  await page.getByLabel("Grade / quality").fill("No. 2");
  await page.getByLabel("Quantity (bushels)").fill(qty);
  await page.getByLabel("Asking price per bushel").fill(price);
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

/** Click that survives the SSR-visible-but-not-yet-hydrated window. */
async function clickUntil(click: () => Promise<void>, done: () => Promise<void>, timeout = 25_000) {
  await expect(async () => {
    await click();
    await done();
  }).toPass({ timeout });
}

async function cancelListing(page: Page, listingId: string) {
  await page.goto(`/farmer/listings/${listingId}`);
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Cancel listing" }).first().click();
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel listing" })
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Listing cancelled")).toBeVisible({ timeout: 3000 }),
  );
}

test("direct purchase reserves stock, shows a countdown, and cancelling releases it", async ({
  page,
  browser,
}) => {
  const name = `E2EBuy${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name, "1000", "5");

  const { ctx, page: b } = await as(browser, buyer);
  await b.goto(`/buyer/listings/${listingId}`);
  await b.waitForLoadState("networkidle");
  const panel = b.getByTestId("purchase-panel");
  await panel.getByLabel("Quantity (bushels)").first().fill("250");
  await expect(panel).toContainText("$1,250.00"); // live preview (server recomputes anyway)
  await panel.getByRole("button", { name: "Reserve and continue" }).click();

  await expect(b).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/);
  await expect(b.getByRole("heading", { name: /Order GH-\d+/ })).toBeVisible();
  await expect(b.getByText("250 bu")).toBeVisible();
  await expect(b.getByText("reserved for you for")).toBeVisible();
  await expect(b.getByTestId("countdown")).toContainText(/\d+:\d\d/);
  await expect(b.getByTestId("order-history")).toContainText("Quantity reserved");
  await expect(b.getByText("paid directly to the carrier", { exact: false })).toBeVisible();
  const orderUrl = b.url();

  // The seller's inventory reflects the reservation
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("750 bu").first()).toBeVisible();
  await expect(page.getByText("250 bu").first()).toBeVisible();
  // ...and can no longer be cancelled outright (a reservation exists)
  await expect(page.getByRole("button", { name: "Cancel listing" })).toHaveCount(0);
  // ...but an unpaid checkout is not an order: the seller does not see it in Orders
  await page.goto("/farmer/orders");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);

  // Buyer cancels: stock returns
  await b.goto(orderUrl);
  await clickUntil(
    async () => {
      await b.getByRole("button", { name: "Cancel order" }).first().click();
      await b
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel order" })
        .click({ timeout: 2000 });
    },
    () =>
      expect(b.getByText("Order cancelled and quantity released")).toBeVisible({ timeout: 3000 }),
  );
  await expect(
    b.getByText("This order was cancelled. Its quantity is available again."),
  ).toBeVisible();
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("1,000 bu").first()).toBeVisible();

  await cancelListing(page, listingId);
  await ctx.close();
});

test("offer flow: validation, farmer accepts, order is created at the offer price", async ({
  page,
  browser,
}) => {
  const name = `E2EOffer${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name, "500", "5");

  const { ctx, page: b } = await as(browser, buyer);
  await b.goto(`/buyer/listings/${listingId}`);
  await b.waitForLoadState("networkidle");
  await b.getByRole("tab", { name: "Make an offer" }).click();
  const panel = b.getByTestId("purchase-panel");
  await panel.getByLabel("Your price per bushel").fill("4.25");
  await panel.getByLabel("Quantity (bushels)").last().fill("200");
  await expect(panel).toContainText("$850.00");
  await panel.getByRole("button", { name: "Submit offer" }).click();
  await expect(b).toHaveURL(/\/buyer\/offers/);
  await expect(b.getByText(name)).toBeVisible();
  await expect(b.getByText("$4.25 / bu").first()).toBeVisible();
  await expect(b.getByText("Pending").first()).toBeVisible();

  // Nothing is reserved until the farmer accepts
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("500 bu").first()).toBeVisible();

  // Farmer accepts from the inbox
  await page.goto(`/farmer/offers?listingId=${listingId}`);
  await expect(page.getByText(name)).toBeVisible();
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Accept" }).first().click();
      await page
        .getByRole("button", { name: "Accept", exact: true })
        .last()
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Offer accepted")).toBeVisible({ timeout: 3000 }),
  );

  // Stock is now reserved, and the buyer has an order at the OFFER price
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("300 bu").first()).toBeVisible();
  await b.goto("/buyer/orders");
  await clickUntilUrl(
    b,
    () =>
      b
        .getByRole("link", { name: /GH-\d+/ })
        .first()
        .click(),
    /\/buyer\/orders\/[0-9a-f-]{36}$/,
  );
  await expect(b.getByRole("heading", { name: /Order GH-\d+/ })).toBeVisible();
  await expect(b.getByText("$4.25 / bu").first()).toBeVisible();
  await expect(b.getByText("$850.00").first()).toBeVisible();
  await expect(b.getByText("Agreed price (accepted offer)")).toBeVisible();

  // release the reservation and tidy up
  await clickUntil(
    async () => {
      await b.getByRole("button", { name: "Cancel order" }).first().click();
      await b
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel order" })
        .click({ timeout: 2000 });
    },
    () =>
      expect(b.getByText("Order cancelled and quantity released")).toBeVisible({ timeout: 3000 }),
  );
  await cancelListing(page, listingId);
  await ctx.close();
});

test("offer must be below asking price; farmer can decline and nothing is reserved", async ({
  page,
  browser,
}) => {
  const name = `E2EDecline${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name, "300", "5");

  const { ctx, page: b } = await as(browser, buyer);
  await b.goto(`/buyer/listings/${listingId}`);
  await b.waitForLoadState("networkidle");
  await b.getByRole("tab", { name: "Make an offer" }).click();
  const panel = b.getByTestId("purchase-panel");
  await panel.getByLabel("Your price per bushel").fill("5");
  await panel.getByLabel("Quantity (bushels)").last().fill("100");
  await panel.getByRole("button", { name: "Submit offer" }).click();
  await expect(panel.getByText("Offer must be below the asking price")).toBeVisible();

  await panel.getByLabel("Your price per bushel").fill("4.5");
  await panel.getByRole("button", { name: "Submit offer" }).click();
  await expect(b).toHaveURL(/\/buyer\/offers/);

  await page.goto(`/farmer/offers?listingId=${listingId}`);
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Decline" }).first().click();
      await page
        .getByRole("button", { name: "Decline", exact: true })
        .last()
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Offer declined")).toBeVisible({ timeout: 3000 }),
  );
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("300 bu").first()).toBeVisible();
  await cancelListing(page, listingId);
  await ctx.close();
});

test("access control: orders, lab and cron are protected", async ({ page, browser, request }) => {
  // Buyer cannot open the lab or farmer pages
  await buyer(page);
  for (const path of ["/admin/lab", "/farmer/offers", "/farmer/orders"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden/);
  }

  // Another buyer cannot open this buyer's order
  const name = `E2EOwnOrder${Date.now()}`;
  const { ctx: fCtx, page: f } = await as(browser, farmer);
  const listingId = await createListing(f, name, "100", "5");
  await page.goto(`/buyer/listings/${listingId}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("purchase-panel").getByLabel("Quantity (bushels)").first().fill("10");
  await page.getByRole("button", { name: "Reserve and continue" }).click();
  await expect(page).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/);
  const orderUrl = page.url();

  const other = await browser.newContext();
  const o = await other.newPage();
  await o.goto("/register");
  await o.waitForLoadState("networkidle");
  await o.getByLabel("Full name").fill("Other Buyer");
  await o.getByLabel("Phone", { exact: true }).fill("402-555-0999");
  await o.getByLabel("Email").fill(`e2e-buyer2-${Date.now()}@example.com`);
  await o.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
  await o.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
  await o.getByRole("button", { name: "Create account" }).click();
  await enterEmailedCode(o);
  await expect(o).toHaveURL(/\/buyer\/dashboard/);
  await o.goto(orderUrl);
  await expect(o.getByText("Page not found")).toBeVisible();
  await other.close();

  // The order is unpaid, so for the seller it does not exist yet: not listed, and its page is not found
  await f.goto("/farmer/orders");
  await expect(f.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(f.getByText(name)).toHaveCount(0);
  await f.goto(orderUrl.replace("/buyer/orders/", "/farmer/orders/"));
  await expect(f.getByText("Page not found")).toBeVisible();

  // tidy
  await page.goto(orderUrl);
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Cancel order" }).first().click();
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel order" })
        .click({ timeout: 2000 });
    },
    () =>
      expect(page.getByText("Order cancelled and quantity released")).toBeVisible({
        timeout: 3000,
      }),
  );
  await cancelListing(f, listingId);
  await fCtx.close();

  // Cron endpoint requires the secret
  const denied = await request.get("/api/cron/expire-reservations");
  expect(denied.status()).toBe(401);
  const wrong = await request.get("/api/cron/expire-reservations", {
    headers: { authorization: "Bearer nope" },
  });
  expect(wrong.status()).toBe(401);
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET not available to the test process");
  const ok = await request.get("/api/cron/expire-reservations", {
    headers: { authorization: `Bearer ${secret}` },
  });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ ok: true });
});

test("inventory lab: SAFE race reconciles, UNSAFE race is caught", async ({ page }) => {
  test.setTimeout(120_000); // many sequential steps, slower on the mobile project
  await admin(page);
  await page.goto("/admin/lab");
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Backend teaching lab")).toBeVisible();
  const race = page.getByTestId("lab-race");

  // Start from a clean slate (retry until React has hydrated the buttons)
  await clickUntil(
    () => page.getByRole("button", { name: "Clean up lab data" }).click(),
    () =>
      expect(page.getByText("Create a sandbox listing to begin")).toBeVisible({ timeout: 4000 }),
  );
  await clickUntil(
    () => page.getByRole("button", { name: "New sandbox listing" }).click(),
    () => expect(page.getByTestId("lab-state")).toBeVisible({ timeout: 4000 }),
  );
  await expect(page.getByTestId("reconciliation")).toContainText(
    "OK: total = available + reserved + sold",
  );

  // SAFE: 20 buyers x 100 on 1000 -> exactly 10 win
  await clickUntil(
    () => race.getByRole("button", { name: /Fire 20 buyers/ }).click(),
    () => expect(page.getByTestId("race-result")).toBeVisible({ timeout: 8000 }),
  );
  await expect(page.getByTestId("race-result")).toContainText("SAFE: 10 succeeded, 10 rejected");
  await expect(page.getByTestId("race-result")).toContainText("RECONCILES");
  await expect(page.getByTestId("trace").first()).toContainText("FOR UPDATE");

  // UNSAFE on a fresh sandbox: the report must catch the oversell
  await clickUntil(
    () => page.getByRole("button", { name: "New sandbox listing" }).click(),
    () => expect(page.getByTestId("race-result")).toHaveCount(0, { timeout: 4000 }),
  );
  await race.locator("label.ant-segmented-item", { hasText: "UNSAFE" }).click();
  await expect(race.getByText("Race window (ms)")).toBeVisible();
  await clickUntil(
    () => race.getByRole("button", { name: /Fire 20 buyers/ }).click(),
    () => expect(page.getByTestId("race-result")).toBeVisible({ timeout: 8000 }),
  );
  await expect(page.getByTestId("race-result")).toContainText("MISMATCH");
  await expect(page.getByTestId("reconciliation")).toContainText("BROKEN");

  await clickUntil(
    () => page.getByRole("button", { name: "Clean up lab data" }).click(),
    () =>
      expect(page.getByText("Create a sandbox listing to begin")).toBeVisible({ timeout: 4000 }),
  );
});
