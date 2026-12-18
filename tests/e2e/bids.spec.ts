import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  buyAndPay,
  clickUntilUrl,
  loginAs,
  requestFreight,
  submitBid,
  enterEmailedCode,
} from "./helpers";

const farmer = (p: Page) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (p: Page) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const carrier = (p: Page) => loginAs(p, "transport@grainhubb.local", /\/transport\/dashboard/);

async function as(browser: Browser, login: (p: Page) => Promise<void>) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page);
  return { ctx, page };
}

async function createListing(page: Page, commodity: string) {
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(commodity);
  await page.getByLabel("Grade / quality").fill("No. 2");
  await page.getByLabel("Quantity (bushels)").fill("10000");
  await page.getByLabel("Asking price per bushel").fill("4.5");
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

async function cancelListing(page: Page, listingId: string) {
  await page.goto(`/farmer/listings/${listingId}`);
  // Retry: the button is visible in SSR HTML slightly before React hydrates it.
  await expect(async () => {
    // After a sale only the unpurchased portion can be cancelled.
    const label = /^Cancel (listing|unpurchased portion)$/;
    await page.getByRole("button", { name: label }).first().click();
    await page.getByRole("tooltip").getByRole("button", { name: label }).click({ timeout: 2000 });
    await expect(page.getByText(/^(Listing|Unpurchased portion) cancelled$/)).toBeVisible({
      timeout: 3000,
    });
  }).toPass({ timeout: 25_000 });
}

/** A listing, a paid purchase of 300 bu, and the buyer's request for freight quotes. */
async function paidLoad(page: Page, browser: Browser, name: string) {
  await farmer(page);
  const listingId = await createListing(page, name);
  const { ctx, page: b } = await as(browser, buyer);
  const orderId = await buyAndPay(b, listingId, "300");
  return { listingId, orderId, bCtx: ctx, b };
}

test("carriers can only quote a load once the buyer has paid and given a destination", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EFreight${Date.now()}`;
  const { listingId, orderId, bCtx, b } = await paidLoad(page, browser, name);

  // Listings themselves are no longer biddable: old links go to the loads list
  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  await expect(c).toHaveURL(/\/transport\/freight$/);

  // Paid, but no destination yet: not offered to carriers
  await c.goto(`/transport/freight/${orderId}`);
  await expect(c.getByText("Page not found")).toBeVisible();

  // The buyer asks for quotes; the load appears with its route but no buyer identity
  await requestFreight(b, orderId);
  await c.goto("/transport/freight");
  const row = c.getByRole("row", { name: new RegExp(name) });
  await expect(row).toContainText("Omaha, NE, 68102");
  await expect(row).toContainText("Ames, IA");
  await c.goto(`/transport/freight/${orderId}`);
  await expect(c.getByTestId("freight-load")).toContainText("300 bu");
  await expect(c.getByText("88 Elevator Rd")).toHaveCount(0);
  await expect(c.getByText("Maria Lopez")).toHaveCount(0);
  await expect(c.getByText("402-555-0178")).toHaveCount(0);

  await cCtx.close();
  await bCtx.close();
  await cancelListing(page, listingId);
});

test("transport bid lifecycle: place, edit, visible to the buyer, withdraw, rebid", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EBid${Date.now()}`;
  const { listingId, orderId, bCtx, b } = await paidLoad(page, browser, name);
  await requestFreight(b, orderId);

  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/freight/${orderId}`);
  const panel = c.getByTestId("bid-panel");
  await expect(panel).toContainText("never part of the GrainHubb checkout");

  // Place a bid
  await panel.getByLabel("Quoted amount (this load)").fill("1250.50");
  await panel.getByLabel("Notes (optional)").fill("Hopper trailer, can load Monday");
  await panel.getByRole("button", { name: "Submit bid" }).click();
  await expect(c.getByText("Bid submitted")).toBeVisible();
  await expect(panel).toContainText("$1,250.50");
  await expect(panel.getByRole("button", { name: "Submit bid" })).toHaveCount(0);

  // Appears in My bids
  await c.goto("/transport/bids");
  await expect(c.getByRole("link", { name: new RegExp(name) })).toBeVisible();

  // Edit it
  await c.goto(`/transport/freight/${orderId}`);
  // Retry the click: the button is visible in SSR HTML slightly before React hydrates it.
  await expect(async () => {
    await c.getByRole("button", { name: "Edit bid" }).click();
    await expect(c.getByLabel("Quoted amount (this load)")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await c.getByLabel("Quoted amount (this load)").fill("1100");
  await c.getByRole("button", { name: "Save changes" }).click();
  await expect(c.getByText("Bid updated")).toBeVisible();
  await expect(panel).toContainText("$1,100.00");

  // The buyer sees the quote with the company name but no contact details
  await b.goto(`/buyer/orders/${orderId}`);
  const quotes = b.getByTestId("freight-panel");
  await expect(quotes).toContainText("Prairie Haulers LLC");
  await expect(quotes).toContainText("$1,100.00");
  await expect(b.getByText("319-555-0199")).toHaveCount(0);
  await expect(b.getByText("MC-765432")).toHaveCount(0);
  // ...and can no longer change the destination the quote was priced for
  await expect(quotes.getByRole("button", { name: "Change destination" })).toHaveCount(0);

  // Withdraw: disappears from the buyer's view
  await c.getByRole("button", { name: "Withdraw bid" }).click();
  await c.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(c.getByText("Bid withdrawn")).toBeVisible();
  await b.reload();
  await expect(b.getByTestId("freight-panel")).toContainText("Waiting for quotes");

  // The company can bid again
  await c.goto(`/transport/freight/${orderId}`);
  await expect(c.getByRole("button", { name: "Submit bid" })).toBeVisible();

  await cCtx.close();
  await bCtx.close();
  await cancelListing(page, listingId);
});

test("validation and access control", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const { listingId, orderId, bCtx, b } = await paidLoad(page, browser, `E2EValid${Date.now()}`);

  // The destination is required and the ZIP is checked
  await b.goto(`/buyer/orders/${orderId}`);
  await b.waitForLoadState("networkidle");
  const freight = b.getByTestId("freight-panel");
  await freight.getByLabel("Delivery address").fill("88 Elevator Rd");
  await freight.getByLabel("City").fill("Omaha");
  await freight.getByLabel("State").fill("NE");
  await freight.getByLabel("ZIP code").fill("12");
  await freight.getByRole("button", { name: "Request freight quotes" }).click();
  await expect(b.getByText("Enter a 5-digit ZIP code")).toBeVisible();
  await requestFreight(b, orderId);

  // Amount is required
  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/freight/${orderId}`);
  await expect(async () => {
    await c.getByRole("button", { name: "Submit bid" }).click();
    await expect(c.getByText("Enter your rate")).toBeVisible({ timeout: 2000 });
  }).toPass();

  // Buyers and farmers cannot reach transport bid pages
  await b.goto("/transport/bids");
  await expect(b).toHaveURL(/\/forbidden/);
  const { ctx: fCtx, page: f } = await as(browser, farmer);
  await f.goto("/transport/freight");
  await expect(f).toHaveURL(/\/forbidden/);
  await fCtx.close();
  await cCtx.close();
  await bCtx.close();
  await cancelListing(page, listingId);
});

test("another company sees only a count, never the other quote, and nothing after the award", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EOwn${Date.now()}`;
  const { listingId, orderId, bCtx, b } = await paidLoad(page, browser, name);
  await requestFreight(b, orderId);

  const { ctx, page: c } = await as(browser, carrier);
  await submitBid(c, orderId, "640");

  // Register a second carrier
  const other = await browser.newContext();
  const o = await other.newPage();
  await o.goto("/register?role=carrier");
  await o.waitForLoadState("networkidle");
  await o.getByLabel("Company name").fill("Second Haulers");
  await o.getByLabel("Contact name").fill("Sam");
  await o.getByLabel("Phone", { exact: true }).fill("319-555-0888");
  await o.getByLabel("Email").fill(`e2e-carrier-${Date.now()}@example.com`);
  await o.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
  await o.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
  await o.getByRole("button", { name: "Create account" }).click();
  await enterEmailedCode(o);
  await expect(o).toHaveURL(/\/transport\/dashboard/);

  await o.goto(`/transport/freight/${orderId}`);
  await expect(o.getByTestId("bid-panel")).toContainText("1 other company has bid on this load");
  await expect(o.getByText("$640.00")).toHaveCount(0);

  // The buyer chooses the first carrier: the load closes for everyone else
  await b.goto(`/buyer/orders/${orderId}`);
  await b.waitForLoadState("networkidle");
  await expect(async () => {
    await b.getByTestId("freight-panel").getByRole("button", { name: "Choose" }).first().click();
    await b.getByRole("button", { name: "Choose carrier" }).click({ timeout: 2000 });
    await expect(b.getByTestId("order-carrier")).toContainText("Prairie Haulers LLC", {
      timeout: 5000,
    });
  }).toPass({ timeout: 25_000 });

  await o.goto(`/transport/freight/${orderId}`);
  await expect(o.getByText("Page not found")).toBeVisible();
  await c.goto("/transport/bids");
  await clickUntilUrl(
    c,
    () => c.getByRole("link", { name: new RegExp(name) }).click(),
    /\/transport\/loads\/[0-9a-f-]{36}$/,
  );
  await expect(c.getByTestId("buyer-contact")).toContainText("Maria Lopez");
  await expect(c.getByTestId("load-cargo")).toContainText("88 Elevator Rd");

  await ctx.close();
  await other.close();
  await bCtx.close();
  await cancelListing(page, listingId);
});

test("the buyer sees every freight quote on one page and can choose from it", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const name = `E2EQuotes${Date.now()}`;
  const { listingId, orderId, bCtx, b } = await paidLoad(page, browser, name);
  await requestFreight(b, orderId);
  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await submitBid(c, orderId, "820");

  // The dashboard points the buyer at quotes waiting for a decision
  await b.goto("/buyer/dashboard");
  await clickUntilUrl(
    b,
    () => b.getByRole("link", { name: /Freight quotes to review/ }).click(),
    /\/buyer\/freight\?view=open$/,
  );
  const card = b.getByTestId("freight-load-card").filter({ hasText: name });
  await expect(card).toContainText("Omaha, NE, 68102");
  await expect(card).toContainText("Prairie Haulers LLC");
  await expect(card).toContainText("$820.00");
  await expect(b.getByText("319-555-0199")).toHaveCount(0); // no carrier contact before choosing

  // Choose right here: the load leaves "Awaiting your choice"...
  await b.waitForLoadState("networkidle");
  await expect(async () => {
    await card.getByRole("button", { name: "Choose" }).click();
    await b.getByRole("button", { name: "Choose carrier" }).click({ timeout: 2000 });
    await expect(b.getByText("Prairie Haulers LLC selected")).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 25_000 });
  await expect(card).toHaveCount(0);

  // ...and shows under "Carrier chosen"
  await b.goto("/buyer/freight?view=chosen");
  await expect(b.getByTestId("freight-load-card").filter({ hasText: name })).toContainText(
    "Chosen",
  );

  await cCtx.close();
  await bCtx.close();
  await cancelListing(page, listingId);
});
