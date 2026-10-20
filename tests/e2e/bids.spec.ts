import { expect, test, type Browser, type Page } from "@playwright/test";
import { clickUntilUrl, loginAs } from "./helpers";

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
    await page.getByRole("button", { name: "Cancel listing" }).first().click();
    await page
      .getByRole("tooltip")
      .getByRole("button", { name: "Cancel listing" })
      .click({ timeout: 2000 });
    await expect(page.getByText("Listing cancelled")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 25_000 });
}

test("transport bid lifecycle: place, edit, visible to buyer and farmer, withdraw, rebid", async ({
  page,
  browser,
}) => {
  const name = `E2EBid${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name);

  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  const panel = c.getByTestId("bid-panel");
  await expect(panel).toContainText("never part of the GrainHubb checkout");

  // Place a bid
  await panel.getByLabel("Quoted transportation amount").fill("1250.50");
  await panel.getByLabel("Notes (optional)").fill("Hopper trailer, can load Monday");
  await panel.getByRole("button", { name: "Submit bid" }).click();
  await expect(c.getByText("Bid submitted")).toBeVisible();
  await expect(panel).toContainText("$1,250.50");
  await expect(panel).toContainText("whole load");
  await expect(panel.getByRole("button", { name: "Submit bid" })).toHaveCount(0);

  // Appears in My bids
  await c.goto("/transport/bids");
  await expect(c.getByRole("link", { name })).toBeVisible();

  // Edit it
  await c.goto(`/transport/listings/${listingId}`);
  // Retry the click: the button is visible in SSR HTML slightly before React hydrates it.
  await expect(async () => {
    await c.getByRole("button", { name: "Edit bid" }).click();
    await expect(c.getByLabel("Quoted transportation amount")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await c.getByLabel("Quoted transportation amount").fill("1100");
  await c.getByRole("button", { name: "Save changes" }).click();
  await expect(c.getByText("Bid updated")).toBeVisible();
  await expect(panel).toContainText("$1,100.00");

  // Buyer sees the option with company name but no contact details
  const { ctx: bCtx, page: b } = await as(browser, buyer);
  await b.goto(`/buyer/listings/${listingId}`);
  const list = b.getByTestId("bid-list");
  await expect(list).toContainText("Prairie Haulers LLC");
  await expect(list).toContainText("$1,100.00");
  await expect(list).toContainText("not included in GrainHubb checkout");
  await expect(b.getByText("319-555-0199")).toHaveCount(0);
  await expect(b.getByText("MC-765432")).toHaveCount(0);

  // Farmer sees it too
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByTestId("bid-list")).toContainText("Prairie Haulers LLC");

  // Withdraw: disappears from buyer view
  await c.getByRole("button", { name: "Withdraw bid" }).click();
  await c.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(c.getByText("Bid withdrawn")).toBeVisible();
  await b.reload();
  await expect(b.getByTestId("bid-list")).toContainText("No transportation bids yet");

  // The company can bid again
  await c.goto(`/transport/listings/${listingId}`);
  await expect(c.getByRole("button", { name: "Submit bid" })).toBeVisible();

  await cancelListing(page, listingId);
  await cCtx.close();
  await bCtx.close();
});

test("a cancelled listing withdraws bids and closes bidding", async ({ page, browser }) => {
  const name = `E2EClosed${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name);

  const { ctx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  await c.getByLabel("Quoted transportation amount").fill("500");
  await c.getByRole("button", { name: "Submit bid" }).click();
  await expect(c.getByText("Bid submitted")).toBeVisible();

  await cancelListing(page, listingId);

  await c.goto(`/transport/listings/${listingId}`);
  await expect(c.getByText("This listing is no longer available")).toBeVisible();

  await c.goto("/transport/bids?status=WITHDRAWN");
  await clickUntilUrl(
    c,
    () => c.getByRole("link", { name }).click(),
    /\/transport\/bids\/[0-9a-f-]{36}$/,
  );
  await expect(c.getByTestId("bid-panel")).toContainText("Bidding is closed");
  await expect(c.getByRole("button", { name: "Submit bid" })).toHaveCount(0);
  await ctx.close();
});

test("validation and access control", async ({ page, browser }) => {
  // Amount is required (use a fresh listing so this carrier has no bid on it yet)
  await farmer(page);
  const listingId = await createListing(page, `E2EValid${Date.now()}`);
  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  await expect(async () => {
    await c.getByRole("button", { name: "Submit bid" }).click();
    await expect(c.getByText("Enter your quoted amount")).toBeVisible({ timeout: 2000 });
  }).toPass();

  // Buyers and farmers cannot reach transport bid pages
  const { ctx, page: b } = await as(browser, buyer);
  await b.goto("/transport/bids");
  await expect(b).toHaveURL(/\/forbidden/);
  const { ctx: fCtx, page: f } = await as(browser, farmer);
  await f.goto("/transport/listings");
  await expect(f).toHaveURL(/\/forbidden/);
  await ctx.close();
  await fCtx.close();
  await cCtx.close();
  await cancelListing(page, listingId);
});

test("another company cannot open someone else's bid", async ({ page, browser }) => {
  const name = `E2EOwn${Date.now()}`;
  await farmer(page);
  const listingId = await createListing(page, name);

  const { ctx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  await c.getByLabel("Quoted transportation amount").fill("640");
  await c.getByRole("button", { name: "Submit bid" }).click();
  await expect(c.getByText("Bid submitted")).toBeVisible();
  await c.goto("/transport/bids");
  await clickUntilUrl(
    c,
    () => c.getByRole("link", { name }).click(),
    /\/transport\/bids\/[0-9a-f-]{36}$/,
  );
  const bidUrl = c.url();
  expect(bidUrl).toMatch(/\/transport\/bids\/[0-9a-f-]{36}$/);

  // Register a second carrier and try the first one's bid URL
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
  await expect(o).toHaveURL(/\/transport\/dashboard/);
  await o.goto(bidUrl);
  await expect(o.getByText("Page not found")).toBeVisible();

  // The second company sees only a count, never the other quote
  await o.goto(`/transport/listings/${listingId}`);
  await expect(o.getByTestId("bid-panel")).toContainText("1 company has bid on this load");
  await expect(o.getByText("$640.00")).toHaveCount(0);

  await cancelListing(page, listingId);
  await ctx.close();
  await other.close();
});
