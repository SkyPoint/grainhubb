import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginAs, requestFreight, SEED_PASSWORD, submitBid, enterEmailedCode } from "./helpers";

/**
 * One continuous marketplace story across all four roles (SRS section 27.3 scenarios, adapted to the
 * client decisions): listing with minimum purchase -> partial purchase -> payment by verified webhook
 * (replayed safely) -> buyer gives a destination -> carrier quotes the route -> carrier chosen ->
 * carrier gets buyer contact and delivery address ->
 * reviews -> offers (accept / decline) -> two buyers racing for the last bushels -> real emails
 * through SMTP -> admin oversight and moderation.
 */

const MAILPIT = "http://localhost:8025";
const farmer = (p: Page) => loginAs(p, "farmer@grainhubb.local", /\/farmer\/dashboard/);
const buyer = (p: Page) => loginAs(p, "buyer@grainhubb.local", /\/buyer\/dashboard/);
const carrier = (p: Page) => loginAs(p, "transport@grainhubb.local", /\/transport\/dashboard/);
const admin = (p: Page) => loginAs(p, "admin@grainhubb.local", /\/admin\/dashboard/);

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

async function registerBuyer(browser: Browser, email: string, phone: string) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto("/register");
  await p.waitForLoadState("networkidle");
  await p.getByLabel("Full name").fill("Second Buyer");
  await p.getByLabel("Phone", { exact: true }).fill(phone);
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password", { exact: true }).fill(SEED_PASSWORD);
  await p.getByLabel("Confirm password").fill(SEED_PASSWORD);
  await p.getByRole("button", { name: "Create account" }).click();
  await enterEmailedCode(p);
  await expect(p).toHaveURL(/\/buyer\/dashboard/);
  return { ctx, page: p };
}

async function reserve(page: Page, listingId: string, qty: string) {
  await page.goto(`/buyer/listings/${listingId}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("purchase-panel").getByLabel("Quantity (bushels)").first().fill(qty);
  await page.getByRole("button", { name: "Reserve and continue" }).click();
}

/** Opens checkout, pays through the mock hosted page, returns the provider reference. */
async function payOrder(b: Page): Promise<string> {
  await clickUntil(
    () => b.getByTestId("continue-checkout").click({ timeout: 2000 }),
    () => expect(b).toHaveURL(/\/buyer\/checkout\/[0-9a-f-]{36}$/, { timeout: 3000 }),
  );
  await b.waitForLoadState("networkidle");
  await clickUntil(
    () => b.getByRole("button", { name: /^Pay \$/ }).click({ timeout: 2000 }),
    () => expect(b).toHaveURL(/\/mock-pay\/mock_/, { timeout: 4000 }),
  );
  const reference = b.url().split("/").pop()!;
  await b.waitForLoadState("networkidle");
  await clickUntil(
    () => b.getByRole("button", { name: /Pay now/ }).click({ timeout: 2000 }),
    () => expect(b).toHaveURL(/\/return/, { timeout: 4000 }),
  );
  await expect(b.getByTestId("payment-result")).toContainText("Payment confirmed", {
    timeout: 20_000,
  });
  return reference;
}

async function mailFor(query: string) {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(query)}&limit=100`);
  const body = (await res.json()) as {
    messages: { ID: string; Subject: string; To: { Address: string }[] }[];
  };
  return body.messages;
}

async function mailText(id: string) {
  const res = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  const m = (await res.json()) as { Text: string };
  return m.Text;
}

test("complete marketplace journey across all roles", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "one full pass on desktop is enough");
  test.setTimeout(420_000);
  const secret = process.env.PAYMENT_PROVIDER_WEBHOOK_SECRET;
  const cron = process.env.CRON_SECRET;
  const commodity = `Journey${Date.now()}`;

  // ================================================================== 1. farmer lists grain
  await farmer(page);
  await page.goto("/farmer/listings/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Commodity").fill(commodity);
  await page.getByLabel("Grade / quality").fill("No. 2 Yellow");
  await page.getByLabel("Quantity (bushels)").fill("1000");
  await page.getByLabel("Asking price per bushel").fill("5");
  await page.getByLabel("Minimum purchase per order (optional)").fill("100");
  await page.getByLabel("Location").fill("Ames, IA");
  await page.getByLabel("Pickup availability").fill("Weekdays 7am-5pm");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page).toHaveURL(/\/farmer\/listings\/[0-9a-f-]{36}$/);
  const listingId = page.url().split("/").pop()!;

  // ================================================================== 2. carriers cannot quote a listing (only paid loads)
  const { ctx: cCtx, page: c } = await as(browser, carrier);
  await c.goto(`/transport/listings/${listingId}`);
  await expect(c).toHaveURL(/\/transport\/freight$/);

  // ================================================================== 3. buyer finds it, minimum enforced, partial buy
  const { ctx: bCtx, page: b } = await as(browser, buyer);
  await b.goto(`/buyer/marketplace?q=${commodity}`);
  await expect(b.getByTestId("listing-card")).toHaveCount(1);
  await b.getByTestId("listing-card").click();
  await expect(b.getByRole("heading", { name: new RegExp(commodity) })).toBeVisible();
  await expect(b.getByText("515-555-0142")).toHaveCount(0); // seller phone is hidden until the buyer has paid

  await reserve(b, listingId, "50"); // below the 100 bu minimum
  await expect(b.getByText(/minimum/i).first()).toBeVisible();
  await reserve(b, listingId, "300");
  await expect(b).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/);
  const orderId = b.url().split("/").pop()!;
  await expect(b.getByTestId("seller-contact")).toHaveCount(0); // not before payment

  // ================================================================== 4. checkout: commodity only, verified payment
  await clickUntil(
    () => b.getByTestId("continue-checkout").click({ timeout: 2000 }),
    () => expect(b).toHaveURL(/\/buyer\/checkout\//, { timeout: 3000 }),
  );
  // A per-ton fee only (the rate depends on the buyer's plan): no grain, no freight.
  await expect(b.getByTestId("checkout-summary")).toContainText(
    /\d[\d.,]* short tons x \$\d+\.\d\d\/ton/,
  );
  await expect(b.getByTestId("checkout-total")).not.toContainText("1,500");
  await expect(b.getByTestId("checkout-total")).not.toContainText("900");
  const fee = (await b.getByTestId("checkout-total").textContent())!.replace(/[^\d.]/g, "");
  await b.goBack();
  const reference = await payOrder(b);

  // replaying fresh, validly signed events for the same payment must not apply it twice
  if (secret) {
    const replay = async () => {
      const body = JSON.stringify({
        id: `evt_journey_${Date.now()}_${Math.random()}`,
        type: "payment.succeeded",
        data: { reference, amount: fee, currency: "USD" },
      });
      const t = Math.floor(Date.now() / 1000);
      const sig = `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
      const res = await b.request.post("/api/payments/webhook", {
        data: body,
        headers: { "content-type": "application/json", "x-grainhubb-signature": sig },
      });
      return (await res.json()).outcome;
    };
    expect(await replay()).toBe("DUPLICATE");
    expect(await replay()).toBe("DUPLICATE");
  }

  // ================================================================== 5. inventory is exact
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("700 bu").first()).toBeVisible(); // available
  await expect(page.getByText("300 bu").first()).toBeVisible(); // sold

  // ================================================================== 6. freight AFTER payment: destination -> quote -> final choice
  await b.goto(`/buyer/orders/${orderId}`);
  await b.waitForLoadState("networkidle");
  await expect(b.getByTestId("seller-contact")).toContainText("515-555-0142"); // revealed by payment
  await requestFreight(b, orderId);
  await submitBid(c, orderId, "900");
  await b.goto(`/buyer/orders/${orderId}`);
  await b.waitForLoadState("networkidle");
  const choice = b.getByTestId("freight-panel");
  await expect(choice).toContainText("$900.00");
  await clickUntil(
    () =>
      choice
        .getByRole("button", { name: /Choose/ })
        .first()
        .click({ timeout: 2000 }),
    () => expect(b.getByRole("button", { name: "Choose carrier" })).toBeVisible({ timeout: 2000 }),
  );
  await b.getByRole("button", { name: "Choose carrier" }).click();
  await expect(b.getByTestId("order-carrier")).toContainText("Prairie Haulers LLC", {
    timeout: 10_000,
  });
  await expect(b.getByTestId("freight-panel")).toHaveCount(0); // cannot be changed

  // the selected carrier now sees the load with the buyer's name, phone and address, and no email
  await c.goto(`/transport/loads/${orderId}`);
  await expect(c.getByTestId("buyer-contact")).toContainText("Maria Lopez");
  await expect(c.getByTestId("buyer-contact")).toContainText("402-555-0178");
  await expect(c.getByTestId("load-cargo")).toContainText("88 Elevator Rd");
  await expect(c.getByText("buyer@grainhubb.local")).toHaveCount(0);
  // and the bid is locked: the freight page now leads to the awarded load
  await c.goto(`/transport/freight/${orderId}`);
  await expect(c).toHaveURL(new RegExp(`/transport/loads/${orderId}$`));
  await expect(c.getByRole("button", { name: "Withdraw bid" })).toHaveCount(0);

  // ================================================================== 7. reviews (once each)
  await b.goto(`/buyer/orders/${orderId}`);
  for (const [type, stars] of [
    ["FARMER", 4],
    ["TRANSPORT_COMPANY", 3],
  ] as const) {
    const form = b.getByTestId(`review-form-${type}`);
    await clickUntil(
      () => form.locator(".ant-rate-star-first").nth(stars).click({ timeout: 2000 }),
      () => expect(form.locator(".ant-rate-star-full")).toHaveCount(stars + 1, { timeout: 2000 }),
    );
    await form.getByRole("button", { name: "Submit review" }).click();
    await expect(b.getByTestId(`review-${type}`)).toContainText("Thank you", { timeout: 10_000 });
  }
  await expect(b.getByTestId("review-form-FARMER")).toHaveCount(0); // no second review possible

  // ================================================================== 8. offers: accept one, decline another
  const placeOffer = async (price: string, qty: string) => {
    await b.goto(`/buyer/listings/${listingId}`);
    await b.waitForLoadState("networkidle");
    await b.getByRole("tab", { name: "Make an offer" }).click();
    const panel = b.getByTestId("purchase-panel");
    await panel.getByLabel("Your price per bushel").fill(price);
    await panel.getByLabel("Quantity (bushels)").last().fill(qty);
    await panel.getByRole("button", { name: "Submit offer" }).click();
    await expect(b).toHaveURL(/\/buyer\/offers/);
  };
  await placeOffer("4", "100");
  await placeOffer("3.5", "100"); // a buyer may hold several open offers

  await page.goto(`/farmer/offers?listingId=${listingId}`);
  await expect(page.getByText(commodity).first()).toBeVisible();
  // newest first: decline the $3.50 one, accept the $4.00 one
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Decline" }).first().click();
      // click the button inside the confirmation popup, not another row's button
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Decline", exact: true })
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Offer declined")).toBeVisible({ timeout: 3000 }),
  );
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Accept" }).first().click();
      // click the button inside the confirmation popup, not another row's button
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Accept", exact: true })
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Offer accepted")).toBeVisible({ timeout: 3000 }),
  );
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("600 bu").first()).toBeVisible(); // 1000 - 300 sold - 100 reserved

  // buyer pays the accepted-offer order at the OFFER price
  await b.goto("/buyer/orders");
  await clickUntil(
    () =>
      b
        .getByRole("link", { name: /GH-\d+/ })
        .first()
        .click({ timeout: 2000 }),
    () => expect(b).toHaveURL(/\/buyer\/orders\/[0-9a-f-]{36}$/, { timeout: 3000 }),
  );
  await expect(b.getByText("Agreed price (accepted offer)")).toBeVisible();
  await expect(b.getByText("$400.00").first()).toBeVisible();
  await payOrder(b);

  // ================================================================== 9. two buyers race for what is left
  const second = await registerBuyer(
    browser,
    `e2e-journey-${Date.now()}@example.com`,
    "402-555-0999",
  );
  const open = async (p: Page) => {
    await p.goto(`/buyer/listings/${listingId}`);
    await p.waitForLoadState("networkidle");
    await p.getByTestId("purchase-panel").getByLabel("Quantity (bushels)").first().fill("400");
  };
  await Promise.all([open(b), open(second.page)]);
  await Promise.all([
    b.getByRole("button", { name: "Reserve and continue" }).click(),
    second.page.getByRole("button", { name: "Reserve and continue" }).click(),
  ]);
  await expect
    .poll(
      async () =>
        [b, second.page].filter((p) => /\/buyer\/orders\/[0-9a-f-]{36}$/.test(p.url())).length,
      { timeout: 20_000 },
    )
    .toBe(1); // exactly one winner...
  const loser = /\/buyer\/orders\//.test(b.url()) ? second.page : b;
  await expect(loser.getByText(/available|unavailable|only/i).first()).toBeVisible(); // ...and a safe message
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("200 bu").first()).toBeVisible(); // 600 - 400 reserved, books balance
  const winner = loser === b ? second.page : b;

  // ================================================================== 10. real emails through SMTP
  if (cron) {
    // drain the queue (earlier runs may have left rows ahead of ours; each run sends one batch)
    await expect
      .poll(
        async () => {
          const run = await b.request.get("/api/cron/send-emails", {
            headers: { authorization: `Bearer ${cron}` },
          });
          expect(run.status()).toBe(200);
          const out = await run.json();
          return out.sent + out.retried + out.failed;
        },
        { timeout: 120_000, intervals: [200] },
      )
      .toBe(0);
    await expect
      .poll(async () => (await mailFor(commodity)).length, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(3);
    const subjects = (await mailFor(commodity)).map((m) => m.Subject).join(" | ");
    expect(subjects).toContain(`New offer on your ${commodity}`);

    // buyer contact is only in the carrier's selection email
    const selected = (await mailFor("Your bid was selected")).find((m) =>
      m.To.some((t) => t.Address === "transport@grainhubb.local"),
    );
    if (selected) {
      const text = await mailText(selected.ID);
      expect(text).toContain("402-555-0178");
    }
    for (const m of await mailFor(`to:farmer@grainhubb.local ${commodity}`)) {
      expect(await mailText(m.ID)).not.toContain("402-555-0178");
    }
  }

  // ================================================================== 11. in-app notifications
  await page.goto("/account/notifications");
  const inbox = page.getByTestId("notification-list");
  await expect(inbox).toContainText("New offer on");
  await expect(inbox).toContainText("review");
  // one notification can be marked read on its own
  const markOne = page.getByRole("button", { name: /^Mark ".*" as read$/ });
  await expect(markOne.first()).toBeVisible();
  const unreadBefore = await markOne.count();
  await markOne.first().click();
  await expect(markOne).toHaveCount(unreadBefore - 1);
  // clicking a notification opens what it is about
  await inbox
    .getByRole("link", { name: /New offer on/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/farmer\/offers/);
  // and one can be deleted
  await page.goto("/account/notifications");
  // the list shows the latest 50, so check that this particular notification is gone
  const firstRow = page.getByTestId("notification-list").getByRole("listitem").first();
  const openHref = await firstRow.getByRole("link").first().getAttribute("href");
  await firstRow.getByRole("button", { name: /^Delete "/ }).click();
  await expect(page.getByText("Notification deleted")).toBeVisible();
  await expect(page.locator(`a[href="${openHref}"]`)).toHaveCount(0);

  // ================================================================== 12. admin oversight + moderation
  const { ctx: aCtx, page: a } = await as(browser, admin);
  await a.goto("/admin/orders");
  await expect(a.getByText(commodity).first()).toBeVisible();
  await a.goto("/admin/payments");
  await expect(a.getByTestId("payment-issues")).toBeVisible();
  await a.goto("/admin/bids");
  await expect(a.getByText("Selected").first()).toBeVisible(); // locked bids cannot be withdrawn here

  // admin cancels the race winner's unpaid order; stock returns
  await a.goto("/admin/orders?status=PENDING_PAYMENT");
  await expect(a.getByText(commodity).first()).toBeVisible();
  await clickUntil(
    () =>
      a
        .getByRole("row", { name: new RegExp(commodity) })
        .getByRole("button", { name: "Cancel", exact: true })
        .first()
        .click({ timeout: 2000 }),
    () => expect(a.getByRole("dialog")).toBeVisible({ timeout: 2000 }),
  );
  await a.getByPlaceholder("Reason (required)").fill("Journey test cleanup");
  await a.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  await expect(a.getByText("Order cancelled").first()).toBeVisible({ timeout: 15_000 });
  await page.goto(`/farmer/listings/${listingId}`);
  await expect(page.getByText("600 bu").first()).toBeVisible(); // 200 + 400 released

  // admin hides the 3-star carrier review; it stops counting
  await a.goto("/admin/reviews");
  await clickUntil(
    () => a.getByRole("button", { name: "Hide" }).first().click({ timeout: 2000 }),
    () => expect(a.getByRole("dialog")).toBeVisible({ timeout: 2000 }),
  );
  await a.getByPlaceholder("Reason (required)").fill("Journey moderation check");
  await a.getByRole("button", { name: "Hide review" }).click();
  await expect(a.getByText("Review hidden").first()).toBeVisible({ timeout: 15_000 });
  await a.goto("/admin/audit?action=admin.");
  await expect(a.getByText("admin.order_cancelled").first()).toBeVisible();
  await expect(a.getByText("admin.review_hidden").first()).toBeVisible();

  // ================================================================== 13. RBAC across the story
  await expect(async () => {
    await c.goto("/buyer/orders");
    await expect(c).toHaveURL(/\/forbidden/);
  }).toPass();
  await winner.goto("/farmer/listings");
  await expect(winner).toHaveURL(/\/forbidden/);
  await b.goto("/admin/orders");
  await expect(b).toHaveURL(/\/forbidden/);

  // ================================================================== 14. farmer closes out: remainder cancel
  await page.goto(`/farmer/listings/${listingId}`);
  await clickUntil(
    async () => {
      await page.getByRole("button", { name: "Cancel unpurchased portion" }).first().click();
      // click the button inside the confirmation popup, not another row's button
      await page
        .getByRole("tooltip")
        .getByRole("button", { name: "Cancel unpurchased portion", exact: true })
        .click({ timeout: 2000 });
    },
    () => expect(page.getByText("Unpurchased portion cancelled")).toBeVisible({ timeout: 3000 }),
  );
  await b.goto(`/buyer/marketplace?q=${commodity}`);
  await expect(b.getByTestId("listing-card")).toHaveCount(0); // closed to sale

  await Promise.all([cCtx.close(), bCtx.close(), second.ctx.close(), aCtx.close()]);
});
