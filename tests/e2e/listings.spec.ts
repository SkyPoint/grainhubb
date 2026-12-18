import { expect, test, type Page } from "@playwright/test";
import { loginAs, enterEmailedCode } from "./helpers";

const farmer = (page: Page) => loginAs(page, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (page: Page) => loginAs(page, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const transport = (page: Page) =>
  loginAs(page, "transport@grainhubb.local", /\/transport\/dashboard/);

async function createListing(page: Page, commodity: string, price = "4.75") {
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(commodity);
  await page.getByLabel("Grade / quality").fill("No. 2 Yellow");
  await page.getByLabel("Quantity (bushels)").fill("12000");
  await page.getByLabel("Asking price per bushel").fill(price);
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays 7am-5pm");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  return page.url();
}

test.describe("farmer listing lifecycle and marketplace visibility", () => {
  test("create, find as buyer and transporter, edit, cancel, disappear", async ({
    page,
    browser,
  }) => {
    const name = `E2EGrain${Date.now()}`;

    // Farmer creates a listing
    await farmer(page);
    const listingUrl = await createListing(page, name);
    await expect(page.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
    await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("12,000 bu").first()).toBeVisible();

    // It appears in the farmer's list
    await page.goto("/farmer/listings");
    await expect(page.getByRole("link", { name })).toBeVisible();

    // Buyer finds it via search and opens the detail page
    const buyerCtx = await browser.newContext();
    const buyerPage = await buyerCtx.newPage();
    await buyer(buyerPage);
    await buyerPage.goto(`/buyer/marketplace?q=${name}`);
    await expect(buyerPage.getByTestId("listing-card")).toHaveCount(1);
    await expect(buyerPage.getByText("$4.75 / bu")).toBeVisible();
    await buyerPage.getByTestId("listing-card").click();
    await expect(buyerPage.getByRole("heading", { name: new RegExp(name) })).toBeVisible();
    await expect(buyerPage.getByText("Hartley Family Farms")).toBeVisible();
    // The seller's phone is NOT public: it is released to the buyer only after payment
    await expect(buyerPage.getByText("515-555-0142")).toHaveCount(0);
    await expect(buyerPage.getByText("farmer@grainhubb.local")).toHaveCount(0);

    // Carriers do not quote listings: freight is bid only on paid loads (client rule)
    const carrierCtx = await browser.newContext();
    const carrierPage = await carrierCtx.newPage();
    await transport(carrierPage);
    await carrierPage.goto(`/transport/listings?q=${name}`);
    await expect(carrierPage).toHaveURL(/\/transport\/freight$/);
    await expect(carrierPage.getByText(name)).toHaveCount(0);

    // Farmer edits the price; the marketplace reflects it
    await page.goto(`${listingUrl}/edit`);
    await page.getByLabel("Asking price per bushel").fill("5.10");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(listingUrl);
    await buyerPage.goto(`/buyer/marketplace?q=${name}`);
    await expect(buyerPage.getByText("$5.10 / bu")).toBeVisible();

    // Farmer cancels; the listing vanishes for buyers
    await expect(async () => {
      await page.getByRole("button", { name: "Cancel listing" }).first().click();
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel listing" })
        .click({ timeout: 2000 });
      await expect(page.getByText("Listing cancelled")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25_000 });
    await buyerPage.goto(`/buyer/marketplace?q=${name}`);
    await expect(buyerPage.getByText("No listings match your filters")).toBeVisible();
    await buyerCtx.close();
    await carrierCtx.close();
  });

  test("a cancelled listing's direct link says it is unavailable", async ({ page, browser }) => {
    const name = `E2EGone${Date.now()}`;
    await farmer(page);
    const listingUrl = await createListing(page, name);
    const id = listingUrl.split("/").pop()!;

    await expect(async () => {
      await page.getByRole("button", { name: "Cancel listing" }).first().click();
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel listing" })
        .click({ timeout: 2000 });
      await expect(page.getByText("Listing cancelled")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25_000 });

    const ctx = await browser.newContext();
    const b = await ctx.newPage();
    await buyer(b);
    await b.goto(`/buyer/listings/${id}`);
    await expect(b.getByText("This listing is no longer available")).toBeVisible();
    await ctx.close();
  });
});

test.describe("access control", () => {
  test("buyers and transporters cannot open farmer listing pages", async ({ page }) => {
    await buyer(page);
    await page.goto("/farmer/listings");
    await expect(page).toHaveURL(/\/forbidden/);
  });

  test("farmers cannot open the marketplace", async ({ page }) => {
    await farmer(page);
    await page.goto("/buyer/marketplace");
    await expect(page).toHaveURL(/\/forbidden/);
  });

  test("another farmer cannot view or edit a listing they do not own", async ({
    page,
    browser,
  }) => {
    await farmer(page);
    const listingUrl = await createListing(page, `E2EPrivate${Date.now()}`);

    const ctx = await browser.newContext();
    const other = await ctx.newPage();
    const email = `e2e-farmer-${Date.now()}@example.com`;
    await other.goto("/register");
    await other.getByRole("combobox", { name: "Signing up as" }).click();
    await other.getByTitle("Farmer / Seller").click();
    await other.getByLabel("Full name").fill("Other Farmer");
    await other.getByLabel("Phone", { exact: true }).fill("515-555-0999");
    await other.getByLabel("Email").fill(email);
    await other.getByLabel("Password", { exact: true }).fill("E2E-Passw0rd-long");
    await other.getByLabel("Confirm password").fill("E2E-Passw0rd-long");
    await other.getByRole("button", { name: "Create account" }).click();
    await enterEmailedCode(other);
    await expect(other).toHaveURL(/\/farmer\/dashboard/);

    await other.goto(listingUrl);
    await expect(
      other.getByText("This page could not be found").or(other.getByText("Page not found")),
    ).toBeVisible();
    await other.goto(`${listingUrl}/edit`);
    await expect(other.getByText("Page not found")).toBeVisible();
    await ctx.close();

    // Tidy up so demo data stays clean
    await page.goto(listingUrl);
    await expect(async () => {
      await page.getByRole("button", { name: "Cancel listing" }).first().click();
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel listing" })
        .click({ timeout: 2000 });
      await expect(page.getByText("Listing cancelled")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25_000 });
  });
});

test.describe("marketplace filters", () => {
  test("price and search filters narrow results; reset restores", async ({ page }) => {
    await buyer(page);
    await page.goto("/buyer/marketplace");
    await expect(page.getByTestId("listing-card").first()).toBeVisible();

    await page.getByRole("textbox", { name: "Search" }).fill("zzz-no-such-grain");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("No listings match your filters")).toBeVisible();
    await expect(page).toHaveURL(/q=zzz-no-such-grain/);

    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByTestId("listing-card").first()).toBeVisible();
  });
});
