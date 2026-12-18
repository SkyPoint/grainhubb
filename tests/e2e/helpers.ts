import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { parse } from "dotenv";
import { Client } from "pg";

export const SEED_PASSWORD = "GrainHubb!2026";

async function latestCode(email: string): Promise<string | null> {
  const url = process.env.DATABASE_URL ?? parse(readFileSync(".env"))["DATABASE_URL"];
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      "select payload->>'code' as code from email_outbox where to_email = $1 and template = 'LOGIN_CODE' order by created_at desc limit 1",
      [email.toLowerCase()],
    );
    return rows[0]?.code ?? null;
  } finally {
    await client.end();
  }
}

/**
 * Second sign-in step: waits for the "Check your email" screen, reads the code the app queued for
 * the address shown there (the test database has no real mailbox) and types it in.
 */
export async function enterEmailedCode(page: Page) {
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  const email = (await page.locator("main b").first().textContent())?.trim() ?? "";
  let code: string | null = null;
  await expect(async () => {
    code = await latestCode(email);
    expect(code).not.toBeNull();
  }).toPass({ timeout: 10_000 });
  await page.getByLabel("Sign-in code").first().click();
  await page.keyboard.type(code!);
}

/** Signs in through the UI and waits until the role dashboard is shown. */
export async function loginAs(page: Page, email: string, dashboard: RegExp) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await enterEmailedCode(page);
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

async function retry(click: () => Promise<void>, done: () => Promise<void>, timeout = 25_000) {
  await expect(async () => {
    await click();
    await done();
  }).toPass({ timeout });
}

/** Buyer: reserve `qty` bushels and pay through the mock provider. Returns the order id. */
export async function buyAndPay(page: Page, listingId: string, qty: string) {
  await page.goto(`/buyer/listings/${listingId}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("purchase-panel").getByLabel("Quantity (bushels)").first().fill(qty);
  await page.getByRole("button", { name: "Reserve and continue" }).click();
  await expect(page).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/);
  const orderId = page.url().split("/").pop()!;
  await retry(
    () => page.getByTestId("continue-checkout").click(),
    () => expect(page).toHaveURL(/\/buyer\/checkout\/[0-9a-f-]{36}$/, { timeout: 3000 }),
  );
  await page.waitForLoadState("networkidle");
  await retry(
    () => page.getByRole("button", { name: /^Pay \$/ }).click(),
    () => expect(page).toHaveURL(/\/mock-pay\/mock_/, { timeout: 4000 }),
  );
  await page.waitForLoadState("networkidle");
  await retry(
    () => page.getByRole("button", { name: /Pay now/ }).click(),
    () => expect(page).toHaveURL(/\/checkout\/[0-9a-f-]{36}\/return/, { timeout: 4000 }),
  );
  await expect(page.getByTestId("payment-result")).toContainText("Payment confirmed", {
    timeout: 20_000,
  });
  return orderId;
}

/** Buyer: give a delivery destination so carriers can quote the paid load. */
export async function requestFreight(page: Page, orderId: string) {
  await page.goto(`/buyer/orders/${orderId}`);
  await page.waitForLoadState("networkidle");
  const panel = page.getByTestId("freight-panel");
  await panel.getByLabel("Delivery address").fill("88 Elevator Rd");
  await panel.getByLabel("City").fill("Omaha");
  await panel.getByLabel("State").fill("NE");
  await panel.getByLabel("ZIP code").fill("68102");
  await retry(
    () => panel.getByRole("button", { name: "Request freight quotes" }).click(),
    () => expect(panel).toContainText("Waiting for quotes", { timeout: 3000 }),
  );
}

/** Carrier: quote a load that is open for bids. */
export async function submitBid(page: Page, orderId: string, amount: string) {
  await page.goto(`/transport/freight/${orderId}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Quoted amount (this load)").fill(amount);
  await retry(
    () => page.getByRole("button", { name: "Submit bid" }).click(),
    () => expect(page.getByText("Bid submitted")).toBeVisible({ timeout: 3000 }),
  );
}
