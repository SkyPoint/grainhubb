import { afterAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import * as s from "@/server/db/schema";
import { StripePaymentProvider } from "@/server/integrations/payment/stripe";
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
import { db, makeBuyer, makeFarmer, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = {
  reservationMinutes: 30,
  fees: { standardPerTon: "10.00", subscriberPerTon: "5.00", foundingPerTon: "5.00" },
};
const SECRET = "whsec_flow_secret";
const stripe = new Stripe("sk_test_dummy");
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});
let n = 0;

/** A Stripe provider whose network calls are replaced; signature verification is the real thing. */
function stripeProvider(createSession = vi.fn(), refunds = vi.fn()) {
  const client = Object.assign(Object.create(stripe), {
    checkout: {
      sessions: {
        create: createSession,
        retrieve: vi.fn().mockResolvedValue({ payment_intent: "pi_1" }),
      },
    },
    refunds: { create: refunds },
  }) as Stripe;
  return new StripePaymentProvider(client, SECRET);
}

function webhook(type: string, session: Record<string, unknown>, id = `evt_${Date.now()}_${++n}`) {
  const payload = JSON.stringify({
    id,
    object: "event",
    type,
    data: { object: { object: "checkout.session", ...session } },
  });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return { payload, headers: new Headers({ "stripe-signature": header }), id };
}

async function market(total = 100, price = 5) {
  const farmer = await makeFarmer();
  const listing = await createListing(
    db,
    farmer.profile.id,
    {
      commodityType: `Stripe${Date.now()}x${++n}`,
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

describe("Stripe checkout -> signed webhook -> paid order", () => {
  it("starts a Stripe checkout for exactly the platform fee and finalizes on the webhook", async () => {
    const { listing } = await market(100, 5);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);

    const create = vi
      .fn()
      .mockResolvedValue({ id: "cs_flow_1", url: "https://checkout.stripe.com/c/pay/cs_flow_1" });
    const provider = stripeProvider(create);
    const out = await startCheckout(db, asBuyer(buyer), order.id, provider, {
      currency: "USD",
      successUrl: "https://x.test/r?outcome=success",
      cancelUrl: "https://x.test/r?outcome=cancelled",
    });
    expect(out.redirectUrl).toBe("https://checkout.stripe.com/c/pay/cs_flow_1");
    expect(create.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(1120); // 40 bu x 56 lb = 1.12 short tons x $10/ton; the $200 of grain is not charged
    const [attempt] = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.orderId, order.id));
    expect(attempt).toMatchObject({
      provider: "stripe",
      providerReference: "cs_flow_1",
      amount: "11.20",
    });

    const ev = webhook("checkout.session.completed", {
      id: "cs_flow_1",
      amount_total: 1120,
      currency: "usd",
      payment_status: "paid",
    });
    const parsed = provider.parseWebhook(ev.payload, ev.headers);
    expect(await processPaymentEvent(db, "stripe", parsed)).toBe("APPLIED");
    const [paid] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(paid).toMatchObject({ orderStatus: "PAID", paymentStatus: "SUCCEEDED" });

    // Stripe redelivers the same event: harmless
    expect(
      await processPaymentEvent(db, "stripe", provider.parseWebhook(ev.payload, ev.headers)),
    ).toBe("DUPLICATE");
    // a different event for the same session: still not applied twice
    const again = webhook("checkout.session.async_payment_succeeded", {
      id: "cs_flow_1",
      amount_total: 1120,
      currency: "usd",
    });
    expect(
      await processPaymentEvent(db, "stripe", provider.parseWebhook(again.payload, again.headers)),
    ).toBe("DUPLICATE");
    const [listingRow] = await db.select().from(s.listings).where(eq(s.listings.id, listing.id));
    expect(listingRow).toMatchObject({ soldQuantity: "40.000", reservedQuantity: "0.000" });
  });

  it("refuses to finalize when the amount Stripe reports differs from what we asked for", async () => {
    const { listing } = await market();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    const provider = stripeProvider(
      vi.fn().mockResolvedValue({ id: "cs_flow_2", url: "https://checkout.stripe.com/x" }),
    );
    await startCheckout(db, asBuyer(buyer), order.id, provider, {
      currency: "USD",
      successUrl: "https://x.test/r?outcome=success",
      cancelUrl: "https://x.test/r",
    });
    const ev = webhook("checkout.session.completed", {
      id: "cs_flow_2",
      amount_total: 100, // $1.00 instead of the $2.80 fee (0.28 short tons x $10)
      currency: "usd",
      payment_status: "paid",
    });
    expect(
      await processPaymentEvent(db, "stripe", provider.parseWebhook(ev.payload, ev.headers)),
    ).toBe("AMOUNT_MISMATCH");
    expect((await db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0].orderStatus).toBe(
      "PENDING_PAYMENT",
    );
  });

  it("an expired session is recorded as cancelled and the order stays payable", async () => {
    const { listing } = await market();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    const provider = stripeProvider(
      vi.fn().mockResolvedValue({ id: "cs_flow_3", url: "https://checkout.stripe.com/y" }),
    );
    await startCheckout(db, asBuyer(buyer), order.id, provider, {
      currency: "USD",
      successUrl: "https://x.test/r?outcome=success",
      cancelUrl: "https://x.test/r",
    });
    const ev = webhook("checkout.session.expired", {
      id: "cs_flow_3",
      amount_total: 280,
      currency: "usd",
    });
    expect(
      await processPaymentEvent(db, "stripe", provider.parseWebhook(ev.payload, ev.headers)),
    ).toBe("CANCELLATION_RECORDED");
    expect((await db.select().from(s.orders).where(eq(s.orders.id, order.id)))[0].orderStatus).toBe(
      "PENDING_PAYMENT",
    );
  });
});

describe("late payment -> seller alerted -> admin refunds through Stripe", () => {
  async function lateRefundCase() {
    const { farmer, listing } = await market();
    const buyer = await makeBuyer();
    const t0 = new Date("2026-05-01T00:00:00Z");
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, {
      ...OPTS,
      now: t0,
    });
    const reference = `cs_late_${Date.now()}_${++n}`;
    await db.insert(s.paymentAttempts).values({
      orderId: order.id,
      provider: "stripe",
      providerReference: reference,
      amount: order.platformFeeAmount,
      status: "PENDING",
      idempotencyKey: `idem-${reference}`,
    });
    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });
    const provider = stripeProvider();
    const ev = webhook("checkout.session.completed", {
      id: reference,
      amount_total: 280,
      currency: "usd",
      payment_status: "paid",
    });
    const outcome = await processPaymentEvent(
      db,
      "stripe",
      provider.parseWebhook(ev.payload, ev.headers),
    );
    return { farmer, order, reference, outcome };
  }

  it("flags the problem, tells the seller, and lets an admin issue the refund exactly once", async () => {
    const [admin] = await db
      .insert(s.users)
      .values({ email: `adm-${Date.now()}-${++n}@test.dev`, passwordHash: "x", role: "ADMIN" })
      .returning();
    const { farmer, order, reference, outcome } = await lateRefundCase();
    expect(outcome).toBe("REFUND_REQUIRED");
    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, farmer.user.id));
    expect(notes.some((x) => x.type === "REFUND_NEEDED")).toBe(true);

    const issue = (await listPaymentIssues(db)).find((i) => i.orderId === order.id)!;
    expect(issue).toMatchObject({ kind: "REFUND_REQUIRED" });

    const refunds = vi.fn().mockResolvedValue({ id: "re_ok_1", status: "succeeded" });
    const provider = stripeProvider(vi.fn(), refunds);
    const result = await refundPaymentIssue(
      db,
      admin,
      provider,
      issue.id,
      "Seller asked for refund",
    );
    expect(result.refundId).toBe("re_ok_1");
    expect(refunds.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_1" });
    expect(refunds.mock.calls[0][1]).toEqual({ idempotencyKey: `refund:${issue.id}` });

    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.some((e) => e.type === "PAYMENT_REFUNDED")).toBe(true);
    expect((await listPaymentIssues(db)).some((i) => i.id === issue.id)).toBe(false);
    const resolved = (await listPaymentIssues(db, { includeResolved: true })).find(
      (i) => i.id === issue.id,
    );
    expect(resolved?.resolutionNote).toContain("re_ok_1");

    // a second click cannot refund again
    await expect(refundPaymentIssue(db, admin, provider, issue.id, "again")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(refunds).toHaveBeenCalledTimes(1);
    expect(reference).toBeDefined();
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

describe("webhook safety net: asking Stripe directly", () => {
  /** Checkout creates session `id`; looking it up returns `session`. Any other session is open. */
  function lookupProvider(id: string, session: Record<string, unknown>) {
    const retrieve = vi.fn(async (ref: string) =>
      ref === id ? { id, ...session } : { id: ref, status: "open", payment_status: "unpaid" },
    );
    const client = Object.assign(Object.create(stripe), {
      checkout: {
        sessions: {
          create: vi.fn().mockResolvedValue({ id, url: `https://checkout.stripe.com/${id}` }),
          retrieve,
        },
      },
    }) as Stripe;
    return { provider: new StripePaymentProvider(client, SECRET), retrieve };
  }

  async function startedOrder(id: string, session: Record<string, unknown>, qty = 20) {
    const { listing } = await market(100, 5);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, qty, OPTS);
    const { provider, retrieve } = lookupProvider(id, session);
    await startCheckout(db, asBuyer(buyer), order.id, provider, {
      currency: "USD",
      successUrl: "https://x.test/r?outcome=success",
      cancelUrl: "https://x.test/r",
    });
    return { listing, order, provider, retrieve };
  }

  const orderOf = async (id: string) =>
    (await db.select().from(s.orders).where(eq(s.orders.id, id)))[0];

  it("a paid session is applied even if its webhook never arrives, and the late webhook is a duplicate", async () => {
    const paid = {
      status: "complete",
      payment_status: "paid",
      amount_total: 560,
      currency: "usd",
    };
    const { order, provider } = await startedOrder("cs_lookup_1", paid);

    expect(await reconcilePendingPayment(db, provider, order.id)).toBe("APPLIED");
    expect(await orderOf(order.id)).toMatchObject({
      orderStatus: "PAID",
      paymentStatus: "SUCCEEDED",
    });
    // nothing pending any more: no second lookup is made
    expect(await reconcilePendingPayment(db, provider, order.id)).toBeNull();

    const late = webhook("checkout.session.completed", { id: "cs_lookup_1", ...paid });
    expect(
      await processPaymentEvent(db, "stripe", provider.parseWebhook(late.payload, late.headers)),
    ).toBe("DUPLICATE");
  });

  it("an open session changes nothing; a wrong amount is still refused", async () => {
    const open = await startedOrder("cs_lookup_2", { status: "open", payment_status: "unpaid" });
    expect(await reconcilePendingPayment(db, open.provider, open.order.id)).toBeNull();
    expect((await orderOf(open.order.id)).orderStatus).toBe("PENDING_PAYMENT");

    const short = await startedOrder("cs_lookup_3", {
      status: "complete",
      payment_status: "paid",
      amount_total: 100,
      currency: "usd",
    });
    expect(await reconcilePendingPayment(db, short.provider, short.order.id)).toBe(
      "AMOUNT_MISMATCH",
    );
    expect((await orderOf(short.order.id)).orderStatus).toBe("PENDING_PAYMENT");
  });

  it("before the expiry job releases stock, it checks whether the order was in fact paid", async () => {
    const paid = {
      status: "complete",
      payment_status: "paid",
      amount_total: 560,
      currency: "usd",
    };
    const { order, listing, provider } = await startedOrder("cs_lookup_4", paid);
    const later = new Date(Date.now() + 31 * 60_000);

    expect(await reconcileExpiringPayments(db, provider, later)).toBeGreaterThanOrEqual(1);
    await expireReservations(db, { now: later, listingId: listing.id });
    expect(await orderOf(order.id)).toMatchObject({ orderStatus: "PAID" });
  });
});
