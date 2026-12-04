import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import type { PaymentProvider } from "@/server/integrations/payment/types";
import { createListing } from "@/server/services/listings";
import { directPurchase, expireReservations, type PurchaseOptions } from "@/server/services/orders";
import {
  processPaymentEvent,
  reconcileExpiringPayments,
  reconcilePendingPayment,
  startCheckout,
} from "@/server/services/payments";
import { listPaymentIssues, refundPaymentIssue } from "@/server/services/admin";
import { captureResource, fakePayPal, paypalWebhook } from "../stubs/fake-paypal";
import { db, makeBuyer, makeFarmer, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = {
  reservationMinutes: 30,
  fees: { standardPerTon: "10.00", subscriberPerTon: "5.00", foundingPerTon: "5.00" },
};
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});
let n = 0;

const URLS = {
  currency: "USD",
  successUrl: "https://x.test/r?outcome=success",
  cancelUrl: "https://x.test/r?outcome=cancelled",
};

async function market(total = 100, price = 5) {
  const farmer = await makeFarmer();
  const listing = await createListing(
    db,
    farmer.profile.id,
    {
      commodityType: `PayPal${Date.now()}x${++n}`,
      gradeQuality: "No. 2",
      totalQuantity: total,
      askingPricePerBushel: price,
      location: "Ames, IA",
      pickupAvailability: "Weekdays",
    },
    { requireApproval: false },
  );
  return { farmer, listing };
}

async function startedOrder(qty = 40, pp = fakePayPal()) {
  const { listing } = await market(100, 5);
  const buyer = await makeBuyer();
  const { order } = await directPurchase(db, asBuyer(buyer), listing.id, qty, OPTS);
  const out = await startCheckout(db, asBuyer(buyer), order.id, pp.provider, URLS);
  const [attempt] = await db
    .select()
    .from(s.paymentAttempts)
    .where(eq(s.paymentAttempts.orderId, order.id));
  return { pp, listing, order, out, attempt, reference: attempt.providerReference! };
}

const orderOf = async (id: string) =>
  (await db.select().from(s.orders).where(eq(s.orders.id, id)))[0];

describe("PayPal checkout -> approval -> capture -> paid order", () => {
  it("charges exactly the platform fee and finalizes once the capture completes", async () => {
    const { pp, listing, order, out, attempt, reference } = await startedOrder(40);
    expect(out.redirectUrl).toContain(`token=${reference}`);
    // 40 bu x 56 lb = 1.12 short tons x $10/ton; the $200 of grain is not charged
    const created = JSON.parse(pp.requests.find((r) => r.path === "/v2/checkout/orders")!.body);
    expect(created.purchase_units[0].amount).toEqual({ currency_code: "USD", value: "11.20" });
    expect(attempt).toMatchObject({ provider: "paypal", amount: "11.20" });

    // Not approved yet: the return page's lookup changes nothing.
    expect(await reconcilePendingPayment(db, pp.provider, order.id)).toBeNull();

    // Buyer approves on PayPal; the return page's lookup captures and applies it.
    pp.approve(reference);
    expect(await reconcilePendingPayment(db, pp.provider, order.id)).toBe("APPLIED");
    expect(await orderOf(order.id)).toMatchObject({
      orderStatus: "PAID",
      paymentStatus: "SUCCEEDED",
    });
    expect(pp.requests.filter((r) => r.path.endsWith("/capture"))).toHaveLength(1);

    // PayPal's capture webhook arrives afterwards (and is redelivered): harmless.
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource(reference, "11.20"));
    expect(
      await processPaymentEvent(
        db,
        "paypal",
        await pp.provider.parseWebhook(wh.payload, wh.headers),
      ),
    ).toBe("DUPLICATE");
    expect(
      await processPaymentEvent(
        db,
        "paypal",
        await pp.provider.parseWebhook(wh.payload, wh.headers),
      ),
    ).toBe("DUPLICATE");
    const [listingRow] = await db.select().from(s.listings).where(eq(s.listings.id, listing.id));
    expect(listingRow).toMatchObject({ soldQuantity: "40.000", reservedQuantity: "0.000" });
  });

  it("a capture webhook alone (buyer never came back) marks the order paid", async () => {
    const { pp, order, reference } = await startedOrder(10);
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource(reference, "2.80"));
    expect(
      await processPaymentEvent(
        db,
        "paypal",
        await pp.provider.parseWebhook(wh.payload, wh.headers),
      ),
    ).toBe("APPLIED");
    expect((await orderOf(order.id)).orderStatus).toBe("PAID");
  });

  it("refuses to finalize when the amount PayPal reports differs from what we asked for", async () => {
    const { pp, order, reference } = await startedOrder(10);
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource(reference, "1.00"));
    expect(
      await processPaymentEvent(
        db,
        "paypal",
        await pp.provider.parseWebhook(wh.payload, wh.headers),
      ),
    ).toBe("AMOUNT_MISMATCH");
    expect((await orderOf(order.id)).orderStatus).toBe("PENDING_PAYMENT");
  });

  it("a denied capture is recorded as a failure and the order stays payable", async () => {
    const { pp, order, reference } = await startedOrder(10);
    const wh = paypalWebhook("PAYMENT.CAPTURE.DENIED", captureResource(reference, "2.80"));
    expect(
      await processPaymentEvent(
        db,
        "paypal",
        await pp.provider.parseWebhook(wh.payload, wh.headers),
      ),
    ).toBe("FAILURE_RECORDED");
    expect((await orderOf(order.id)).orderStatus).toBe("PENDING_PAYMENT");
  });

  it("before the expiry job releases stock, it captures an order the buyer did approve", async () => {
    const { pp, listing, order, reference } = await startedOrder(20);
    pp.approve(reference);
    const later = new Date(Date.now() + 31 * 60_000);
    expect(await reconcileExpiringPayments(db, pp.provider, later)).toBeGreaterThanOrEqual(1);
    await expireReservations(db, { now: later, listingId: listing.id });
    expect(await orderOf(order.id)).toMatchObject({ orderStatus: "PAID" });
  });
});

describe("late payment -> seller alerted -> admin refunds through PayPal", () => {
  async function lateRefundCase() {
    const { farmer, listing } = await market();
    const buyer = await makeBuyer();
    const t0 = new Date("2026-05-01T00:00:00Z");
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, {
      ...OPTS,
      now: t0,
    });
    const pp = fakePayPal();
    const reference = `PAYPAL-LATE-${Date.now()}-${++n}`;
    pp.seed(reference, "APPROVED", "2.80");
    await db.insert(s.paymentAttempts).values({
      orderId: order.id,
      provider: "paypal",
      providerReference: reference,
      amount: order.platformFeeAmount,
      status: "PENDING",
      idempotencyKey: `idem-${reference}`,
    });
    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });
    await pp.provider.lookupCheckout(reference); // money captured at PayPal
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource(reference, "2.80"));
    const outcome = await processPaymentEvent(
      db,
      "paypal",
      await pp.provider.parseWebhook(wh.payload, wh.headers),
    );
    return { pp, farmer, order, reference, outcome };
  }

  it("flags the problem, tells the seller, and lets an admin issue the refund exactly once", async () => {
    const [admin] = await db
      .insert(s.users)
      .values({ email: `adm-${Date.now()}-${++n}@test.dev`, passwordHash: "x", role: "ADMIN" })
      .returning();
    const { pp, farmer, order, reference, outcome } = await lateRefundCase();
    expect(outcome).toBe("REFUND_REQUIRED");
    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, farmer.user.id));
    expect(notes.some((x) => x.type === "REFUND_NEEDED")).toBe(true);

    const issue = (await listPaymentIssues(db)).find((i) => i.orderId === order.id)!;
    expect(issue).toMatchObject({ kind: "REFUND_REQUIRED" });

    const result = await refundPaymentIssue(
      db,
      admin,
      pp.provider,
      issue.id,
      "Seller asked for refund",
    );
    expect(result.refundId).toMatch(/^REFUND-/);
    const refunds = pp.requests.filter((r) => r.path.endsWith("/refund"));
    expect(refunds).toHaveLength(1);
    expect(refunds[0].path).toBe(`/v2/payments/captures/CAPTURE-${reference}/refund`);
    expect(refunds[0].headers["paypal-request-id"]).toBe(`refund:${issue.id}`);

    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.some((e) => e.type === "PAYMENT_REFUNDED")).toBe(true);
    expect((await listPaymentIssues(db)).some((i) => i.id === issue.id)).toBe(false);
    const resolved = (await listPaymentIssues(db, { includeResolved: true })).find(
      (i) => i.id === issue.id,
    );
    expect(resolved?.resolutionNote).toContain(result.refundId);

    // a second click cannot refund again
    await expect(
      refundPaymentIssue(db, admin, pp.provider, issue.id, "again"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(pp.requests.filter((r) => r.path.endsWith("/refund"))).toHaveLength(1);
  });

  it("refuses to refund through a different provider than the one that took the payment", async () => {
    const [admin] = await db
      .insert(s.users)
      .values({ email: `adm-${Date.now()}-${++n}@test.dev`, passwordHash: "x", role: "ADMIN" })
      .returning();
    const { order } = await lateRefundCase();
    const issue = (await listPaymentIssues(db)).find((i) => i.orderId === order.id)!;
    const other: PaymentProvider = {
      name: "mock",
      createCheckout: vi.fn(),
      parseWebhook: vi.fn(),
      refund: vi.fn(),
    };
    await expect(refundPaymentIssue(db, admin, other, issue.id, "x")).rejects.toMatchObject({
      code: "NOT_REFUNDABLE",
    });
    expect(other.refund).not.toHaveBeenCalled();
  });
});
