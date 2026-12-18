import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginAs, requestFreight, submitBid, enterEmailedCode } from "./helpers";

const farmer = (p: Page) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (p: Page) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const carrier = (p: Page) => loginAs(p, "transport@grainhubb.local", /\/transport\/dashboard/);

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

/** Creates a listing of exactly `qty` bushels at `price`; buying it all makes it sell out (and leave the marketplace). */
async function createListing(page: Page, commodity: string, qty: string, price: string) {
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

async function reserve(page: Page, listingId: string, qty: string) {
  await page.goto(`/buyer/listings/${listingId}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("purchase-panel").getByLabel("Quantity (bushels)").first().fill(qty);
  await page.getByRole("button", { name: "Reserve and continue" }).click();
  await expect(page).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

async function openCheckout(page: Page) {
  await clickUntil(
    () => page.getByTestId("continue-checkout").click(),
    () => expect(page).toHaveURL(/\/buyer\/checkout\/[0-9a-f-]{36}$/, { timeout: 3000 }),
  );
  await page.waitForLoadState("networkidle");
}

async function pay(page: Page, label: RegExp) {
  await clickUntil(
    () => page.getByRole("button", { name: /^Pay \$/ }).click(),
    () => expect(page).toHaveURL(/\/mock-pay\/mock_/, { timeout: 4000 }),
  );
  await page.waitForLoadState("networkidle");
  await clickUntil(
    () => page.getByRole("button", { name: label }).click(),
    () => expect(page).toHaveURL(/\/checkout\/[0-9a-f-]{36}\/return/, { timeout: 4000 }),
  );
}

test("full purchase: pay first, then carriers quote the route and the buyer chooses; contact only after that", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EPay${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name, "100", "4");

  const { ctx: cCtx, page: c } = await as(browser, carrier);
  const { ctx: bCtx, page: b } = await as(browser, buyer);
  const orderId = await reserve(b, listingId, "100");
  await openCheckout(b);

  // GrainHubb charges the per-ton platform fee only, not the grain ($400); transportation is a separate, clearly marked panel.
  await expect(b.getByTestId("checkout-summary")).toContainText(
    /\d[\d.,]* short tons x \$\d+\.\d\d\/ton/,
  );
  await expect(b.getByTestId("checkout-total")).not.toContainText("400");
  const panel = b.getByTestId("transport-panel");
  await expect(panel).toContainText(
    "Paid separately to transportation provider - not included in GrainHubb checkout.",
  );
  // No freight before payment: carriers quote once they know where the grain is going
  await expect(panel).toContainText("After you pay");
  await expect(b.getByRole("radio")).toHaveCount(0);

  // Before payment the carrier has no load at all
  await c.goto(`/transport/loads/${orderId}`);
  await expect(c.getByText("Load GH-")).toHaveCount(0);
  await c.goto(`/transport/freight/${orderId}`);
  await expect(c.getByText("Page not found")).toBeVisible();

  // Pay via the (mock) hosted page; the buyer's browser return proves nothing, the webhook does
  await pay(b, /Pay now/);
  await expect(b.getByTestId("payment-result")).toContainText("Payment confirmed", {
    timeout: 20_000,
  });
  await b.getByTestId("view-seller-contact").click();
  await expect(b.getByText("Paid", { exact: true }).first()).toBeVisible();
  await expect(b.getByTestId("order-history")).toContainText("Payment confirmed");

  // Now the buyer asks for freight quotes and a carrier quotes the route
  await requestFreight(b, orderId);
  await submitBid(c, orderId, "800");

  // The buyer picks the carrier - a final choice
  await b.goto(`/buyer/orders/${orderId}`);
  await b.waitForLoadState("networkidle");
  const choice = b.getByTestId("freight-panel");
  await expect(choice).toContainText("$800.00");
  await clickUntil(
    () =>
      choice
        .getByRole("button", { name: /Choose/ })
        .first()
        .click(),
    () => expect(b.getByRole("button", { name: "Choose carrier" })).toBeVisible({ timeout: 2000 }),
  );
  await b.getByRole("button", { name: "Choose carrier" }).click();
  await expect(b.getByTestId("order-carrier")).toContainText("Prairie Haulers LLC", {
    timeout: 10_000,
  });
  await expect(b.getByTestId("freight-panel")).toHaveCount(0);

  // Once selected, the carrier sees the buyer's name, phone and delivery address, and nothing more
  await c.goto(`/transport/loads/${orderId}`);
  await expect(c.getByTestId("buyer-contact")).toContainText("Maria Lopez");
  await expect(c.getByTestId("buyer-contact")).toContainText("402-555-0178");
  await expect(c.getByTestId("load-cargo")).toContainText("88 Elevator Rd, Omaha, NE, 68102");
  await expect(c.getByText("buyer@grainhubb.local")).toHaveCount(0);
  await c.goto("/transport/loads");
  await expect(c.getByRole("link", { name: /GH-\d+/ }).first()).toBeVisible();

  // The farmer sees the paid order and the listing sold out
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("Sold", { exact: true }).first()).toBeVisible();
  await page.goto(`/farmer/orders/${orderId}`);
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();

  // A paid order can no longer be paid again or have its carrier changed
  await b.goto(`/buyer/checkout/${orderId}`);
  await expect(b.getByText("can no longer be paid")).toBeVisible();

  await cCtx.close();
  await bCtx.close();
});

test("own carrier, failed payment can be retried, cancelled payment keeps the reservation", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await farmer(page);
  const listingId = await createListing(page, `E2ERetry${Date.now()}`, "50", "3");
  const { ctx, page: b } = await as(browser, buyer);
  const orderId = await reserve(b, listingId, "50");
  await openCheckout(b);

  await expect(b.getByTestId("checkout-summary")).toContainText(
    /\d[\d.,]* short tons x \$\d+\.\d\d\/ton/,
  );
  await expect(b.getByTestId("checkout-total")).not.toContainText("150");
  await expect(b.getByTestId("transport-panel")).toContainText("After you pay");

  // Failed payment: not charged, order still payable
  await pay(b, /Simulate failed payment/);
  await expect(b.getByTestId("payment-result")).toContainText("Payment failed", {
    timeout: 20_000,
  });
  await b.goto(`/buyer/orders/${orderId}`);
  await expect(b.getByText("Pending Payment").first()).toBeVisible();

  // Cancelled at the provider: also still payable
  await openCheckout(b);
  await pay(b, /Cancel and go back/);
  await expect(b.getByTestId("payment-result")).toContainText("Payment cancelled", {
    timeout: 20_000,
  });

  // Retry succeeds
  await b.goto(`/buyer/checkout/${orderId}`);
  await b.waitForLoadState("networkidle");
  await pay(b, /Pay now/);
  await expect(b.getByTestId("payment-result")).toContainText("Payment confirmed", {
    timeout: 20_000,
  });
  // Freight is optional: a buyer with their own truck simply never asks for quotes
  await b.goto(`/buyer/orders/${orderId}`);
  await expect(b.getByTestId("freight-panel")).toContainText("Using your own carrier?");
  await ctx.close();
});

test("webhook endpoint rejects forged, unsigned and replayed requests", async ({ request }) => {
  const secret = process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET;
  test.skip(!secret, "webhook secret not available to the test process");
  const body = JSON.stringify({
    id: `evt_e2e_${Date.now()}`,
    type: "payment.succeeded",
    data: {
      reference: "mock_00000000000000000000000000000000000",
      amount: "1.00",
      currency: "USD",
    },
  });
  const sign = (t: number, key = secret!) =>
    `t=${t},v1=${createHmac("sha256", key).update(`${t}.${body}`).digest("hex")}`;
  const post = (headers: Record<string, string>, data = body) =>
    request.post("/api/payments/webhook", {
      data,
      headers: { "content-type": "application/json", ...headers },
    });
  const now = Math.floor(Date.now() / 1000);

  expect((await post({})).status()).toBe(400); // unsigned
  expect((await post({ "x-grainhubb-signature": sign(now, "wrong-secret") })).status()).toBe(400); // forged
  expect(
    (await post({ "x-grainhubb-signature": sign(now) }, body.replace("1.00", "1000.00"))).status(),
  ).toBe(400); // tampered
  expect((await post({ "x-grainhubb-signature": sign(now - 3600) })).status()).toBe(400); // replayed/stale

  const ok = await post({ "x-grainhubb-signature": sign(now) });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ received: true, outcome: "UNKNOWN_REFERENCE" });
  const again = await post({ "x-grainhubb-signature": sign(now) });
  expect((await again.json()).outcome).toBe("DUPLICATE");
});

test("access control around checkout and the demo provider", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await farmer(page);
  const listingId = await createListing(page, `E2EAcl${Date.now()}`, "20", "2");
  const { ctx, page: b } = await as(browser, buyer);
  const orderId = await reserve(b, listingId, "20");

  // Another buyer cannot open this checkout or poll its status
  const other = await browser.newContext();
  const o = await other.newPage();
  await o.goto("/register");
  await o.waitForLoadState("networkidle");
  await o.getByLabel("Full name").fill("Other Buyer");
  await o.getByLabel("Phone", { exact: true }).fill("402-555-0999");
  await o.getByLabel("Email").fill(`e2e-pay-${Date.now()}@example.com`);
  await o.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
  await o.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
  await o.getByRole("button", { name: "Create account" }).click();
  await enterEmailedCode(o);
  await expect(o).toHaveURL(/\/buyer\/dashboard/);
  await o.goto(`/buyer/checkout/${orderId}`);
  await expect(o.getByText("Page not found")).toBeVisible();
  expect((await o.request.get(`/api/orders/${orderId}/status`)).status()).toBe(404);

  // Farmers and carriers cannot open buyer checkout; unknown demo references 404
  await page.goto(`/buyer/checkout/${orderId}`);
  await expect(page).toHaveURL(/\/forbidden/);
  await o.goto("/mock-pay/mock_00000000000000000000000000000000000");
  await expect(o.getByText("Page not found")).toBeVisible();

  // tidy: release the reservation
  await b.goto(`/buyer/orders/${orderId}`);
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
  await other.close();
  await ctx.close();
});

test("reviews open only after payment; a seller review shows on the listing", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await farmer(page);
  const listingId = await createListing(page, `E2ERev${Date.now()}`, "10", "2");
  const { ctx, page: b } = await as(browser, buyer);
  const orderId = await reserve(b, listingId, "10");
  await expect(b.getByTestId("review-panel")).toHaveCount(0); // not paid yet

  await openCheckout(b);
  await pay(b, /Pay now/);
  await expect(b.getByTestId("payment-result")).toContainText("Payment confirmed", {
    timeout: 20_000,
  });
  await b.goto(`/buyer/orders/${orderId}`);
  const form = b.getByTestId("review-form-FARMER");
  await expect(form).toBeVisible();
  await clickUntil(
    () => form.locator(".ant-rate-star-first").nth(4).click(),
    () => expect(form.locator(".ant-rate-star-full")).toHaveCount(5, { timeout: 2000 }),
  );
  await form.getByPlaceholder("Optional comment").fill("Clean grain, easy pickup");
  await form.getByRole("button", { name: "Submit review" }).click();
  await expect(b.getByTestId("review-FARMER")).toContainText("Clean grain, easy pickup", {
    timeout: 10_000,
  });

  // The seller was told about the sale and the review, in the app (bell + inbox)
  await page.goto("/account/notifications");
  const inbox = page.getByTestId("notification-list");
  await expect(inbox).toContainText("send the buyer an invoice");
  await expect(inbox).toContainText("5-star review");
  await expect(page.getByTestId("notification-bell")).toBeVisible();
  await clickUntil(
    () => page.getByRole("button", { name: "Mark all as read" }).click({ timeout: 2000 }),
    () => expect(page.getByText("You are all caught up")).toBeVisible({ timeout: 3000 }),
  );
  await ctx.close();
});
