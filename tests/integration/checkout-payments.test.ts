import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { MockPaymentProvider, buildMockWebhook } from "@/server/integrations/payment/mock";
import { reconcileListing } from "@/server/services/inventory";
import { createListing } from "@/server/services/listings";
import { placeBid, updateBid, withdrawBid } from "@/server/services/bids";
import {
  cancelOrder,
  directPurchase,
  expireReservations,
  getFarmerOrder,
  getFarmerOrders,
  getOrderCounts,
  type PurchaseOptions,
} from "@/server/services/orders";
import { getPaymentState, processPaymentEvent, startCheckout } from "@/server/services/payments";
import {
  getAwardedLoadCount,
  getFreightStatus,
  getSelectedCarrier,
  getTransportLoad,
  getTransportLoads,
  requestFreightQuotes,
  selectTransport,
} from "@/server/services/transport-selection";
import { DESTINATION, db, makeBuyer, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

const SECRET = "int-test-secret";
const provider = new MockPaymentProvider("http://localhost:3000", SECRET);
const OPTS: PurchaseOptions = {
  reservationMinutes: 30,
  fees: { standardPerTon: "1.50", subscriberPerTon: "0.75", foundingPerTon: "0.75" },
};
const URLS = { currency: "USD", successUrl: "http://x/ok", cancelUrl: "http://x/no" };
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});

async function market(total = 1000, price = 5) {
  const farmer = await makeFarmer();
  const listing = await createListing(
    db,
    farmer.profile.id,
    {
      commodityType: "Corn",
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

async function bidFor(orderId: string, quote = 900) {
  const carrier = await makeTransport();
  const bid = await placeBid(db, carrier.profile.id, orderId, {
    quotedAmount: quote,
    notes: undefined,
  });
  return { carrier, bid };
}

async function orderFor(listingId: string, qty = 100) {
  const buyer = await makeBuyer();
  const { order } = await directPurchase(db, asBuyer(buyer), listingId, qty, OPTS);
  return { buyer, order };
}

/** Delivers a signed provider event through the same code path the webhook route uses. */
async function deliver(
  type: "payment.succeeded" | "payment.failed" | "payment.cancelled",
  reference: string,
  amount: string,
  id?: string,
) {
  const { body, headers } = buildMockWebhook(SECRET, {
    id,
    type,
    reference,
    amount,
    currency: "USD",
  });
  return processPaymentEvent(db, "mock", provider.parseWebhook(body, new Headers(headers)));
}

const orderRow = async (id: string) =>
  (await db.select().from(s.orders).where(eq(s.orders.id, id)))[0];
const bidRow = async (id: string) =>
  (await db.select().from(s.transportationBids).where(eq(s.transportationBids.id, id)))[0];

// ====================================================================== carrier selection

/** Reserve -> start checkout -> verified success webhook. Returns the order after payment. */
async function payFor(buyer: Awaited<ReturnType<typeof makeBuyer>>, orderId: string) {
  const co = await startCheckout(db, asBuyer(buyer), orderId, provider, URLS);
  const [att] = await db
    .select()
    .from(s.paymentAttempts)
    .where(eq(s.paymentAttempts.id, co.attemptId));
  await deliver("payment.succeeded", att.providerReference!, att.amount);
  return orderRow(orderId);
}

/** A paid order whose buyer has asked carriers for quotes (client rule: bids come after purchase). */
async function paidLoad(listingId: string, qty = 100) {
  const { buyer, order } = await orderFor(listingId, qty);
  await payFor(buyer, order.id);
  await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
  return { buyer, order };
}

describe("freight after purchase (optional and final)", () => {
  it("carriers cannot quote and buyers cannot ask for quotes before the purchase is paid", async () => {
    const { listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    await expect(
      requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION),
    ).rejects.toMatchObject({ code: "NOT_PURCHASED" });
    const carrier = await makeTransport();
    await expect(
      placeBid(db, carrier.profile.id, order.id, { quotedAmount: 500, notes: undefined }),
    ).rejects.toMatchObject({ code: "LOAD_NOT_OPEN" });
    const info = await getFreightStatus(db, buyer.profile.id, order.id);
    expect(info).toMatchObject({ canRequest: false, canSelect: false, options: [] });
  });

  it("a paid order needs no carrier: buyers may use their own", async () => {
    const { listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    const after = await payFor(buyer, order.id);
    expect(after.orderStatus).toBe("PAID");
    expect(after.selectedTransportationBidId).toBeNull();
    expect(after.freightRequestedAt).toBeNull();
    expect(await getSelectedCarrier(db, buyer.profile.id, order.id)).toBeNull();
    expect(await getFreightStatus(db, buyer.profile.id, order.id)).toMatchObject({
      canRequest: true,
      requested: false,
      canSelect: false,
    });
  });

  it("selecting locks the bid and shows the buyer the carrier's contact", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id);
    const { carrier, bid } = await bidFor(order.id, 1200);
    await selectTransport(db, asBuyer(buyer), order.id, bid.id);

    expect((await orderRow(order.id)).selectedTransportationBidId).toBe(bid.id);
    expect((await orderRow(order.id)).transportSelectedAt).not.toBeNull();
    expect((await bidRow(bid.id)).status).toBe("SELECTED");

    await expect(
      updateBid(db, carrier.profile.id, bid.id, { quotedAmount: 1, notes: undefined }),
    ).rejects.toMatchObject({ code: "BID_LOCKED" });
    await expect(withdrawBid(db, carrier.profile.id, bid.id)).rejects.toMatchObject({
      code: "BID_LOCKED",
    });
    expect(await getSelectedCarrier(db, buyer.profile.id, order.id)).toMatchObject({
      companyName: "Test Haulers",
      phone: "555-0300",
      quotedAmount: "1200.00",
    });
  });

  it("the choice is FINAL: it cannot be changed or repeated, and the other quotes close", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id);
    const a = await bidFor(order.id, 500);
    const b = await bidFor(order.id, 600);
    await selectTransport(db, asBuyer(buyer), order.id, a.bid.id);
    await expect(selectTransport(db, asBuyer(buyer), order.id, b.bid.id)).rejects.toMatchObject({
      code: "TRANSPORT_LOCKED",
    });
    await expect(selectTransport(db, asBuyer(buyer), order.id, a.bid.id)).rejects.toMatchObject({
      code: "TRANSPORT_LOCKED",
    });
    expect((await orderRow(order.id)).selectedTransportationBidId).toBe(a.bid.id);
    expect((await bidRow(b.bid.id)).status).toBe("NOT_SELECTED");
  });

  it("two simultaneous selections by the same buyer: exactly one wins", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id);
    const a = await bidFor(order.id, 500);
    const b = await bidFor(order.id, 600);
    const results = await Promise.allSettled([
      selectTransport(db, asBuyer(buyer), order.id, a.bid.id),
      selectTransport(db, asBuyer(buyer), order.id, b.bid.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const chosen = (await orderRow(order.id)).selectedTransportationBidId;
    expect([a.bid.id, b.bid.id]).toContain(chosen);
  });

  it("the buyer is offered every live quote on their own order, cheapest first", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id, 1);
    const y = await bidFor(order.id, 800);
    const x = await bidFor(order.id, 700);
    const gone = await bidFor(order.id, 100);
    await withdrawBid(db, gone.carrier.profile.id, gone.bid.id);
    const info = await getFreightStatus(db, buyer.profile.id, order.id);
    expect(info!.options.map((o) => o.bidId)).toEqual([x.bid.id, y.bid.id]);
    expect(info!.options[0].rating).toEqual({ average: null, count: 0 });
    expect(info).toMatchObject({ canSelect: true, canEditDestination: false });
  });

  it("rejects bids on another order, withdrawn bids and other buyers' orders", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id);
    const other = await paidLoad(listing.id);
    const foreign = await bidFor(other.order.id);
    const gone = await bidFor(order.id);
    await withdrawBid(db, gone.carrier.profile.id, gone.bid.id);
    const ok = await bidFor(order.id);
    await expect(
      selectTransport(db, asBuyer(buyer), order.id, foreign.bid.id),
    ).rejects.toMatchObject({ code: "BID_NOT_APPLICABLE" });
    await expect(selectTransport(db, asBuyer(buyer), order.id, gone.bid.id)).rejects.toMatchObject({
      code: "BID_NOT_APPLICABLE",
    });
    const stranger = await makeBuyer();
    await expect(selectTransport(db, asBuyer(stranger), order.id, ok.bid.id)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
  });

  it("works after the listing has sold out: freight belongs to the order, not the listing", async () => {
    const { listing } = await market(100);
    const { buyer, order } = await paidLoad(listing.id, 100);
    const [l] = await db.select().from(s.listings).where(eq(s.listings.id, listing.id));
    expect(l.status).toBe("SOLD");
    const { bid } = await bidFor(order.id, 400);
    await expect(selectTransport(db, asBuyer(buyer), order.id, bid.id)).resolves.toBeUndefined();
  });

  it("a cancelled order cannot ask for or select a carrier", async () => {
    const { listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    await cancelOrder(db, asBuyer(buyer), order.id);
    await expect(
      requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION),
    ).rejects.toMatchObject({ code: "NOT_PURCHASED" });
    const other = await paidLoad(listing.id);
    const { bid } = await bidFor(other.order.id);
    await expect(selectTransport(db, asBuyer(buyer), order.id, bid.id)).rejects.toMatchObject({
      code: "NOT_PURCHASED",
    });
  });
});

describe("what a transportation company can see", () => {
  it("sees the load as awarded only once the buyer selects its bid", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id, 200);
    const { carrier, bid } = await bidFor(order.id, 1500);
    expect((await getTransportLoads(db, carrier.profile.id, { page: 1, pageSize: 10 })).total).toBe(
      0,
    ); // quoted, but not selected
    await selectTransport(db, asBuyer(buyer), order.id, bid.id);
    expect((await getTransportLoads(db, carrier.profile.id, { page: 1, pageSize: 10 })).total).toBe(
      1,
    );
    expect(await getAwardedLoadCount(db, carrier.profile.id)).toBe(1);
  });

  it("on selection receives the buyer's name, phone and delivery address and the farmer's contact, and nothing more", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id, 200);
    const { carrier, bid } = await bidFor(order.id, 1500);
    await selectTransport(db, asBuyer(buyer), order.id, bid.id);

    const load = await getTransportLoad(db, carrier.profile.id, order.id);
    expect(load).toMatchObject({
      quantity: "200.000",
      quotedAmount: "1500.00",
      buyer: { name: "Test Buyer", phone: "555-0200" },
      farmer: { name: "Test Farmer", phone: "555-0100" },
      listing: { location: "Ames, IA" },
      destination: DESTINATION,
    });
    const text = JSON.stringify(load);
    expect(text).not.toMatch(/@test\.dev/); // no emails
    expect(text).not.toMatch(/checkout|platformFee|providerReference|amount":"1000/i);
  });

  it("other carriers never see someone else's load", async () => {
    const { listing } = await market();
    const { buyer, order } = await paidLoad(listing.id);
    const chosen = await bidFor(order.id);
    const rival = await bidFor(order.id);
    await selectTransport(db, asBuyer(buyer), order.id, chosen.bid.id);
    expect(await getTransportLoad(db, rival.carrier.profile.id, order.id)).toBeNull();
    expect(
      (await getTransportLoads(db, rival.carrier.profile.id, { page: 1, pageSize: 10 })).total,
    ).toBe(0);
  });
});

describe("startCheckout: platform fee only", () => {
  it("charges exactly the platform fee, never the grain or freight quoted on the listing", async () => {
    const { listing } = await market(1000, 4);
    const earlier = await paidLoad(listing.id);
    await bidFor(earlier.order.id, 7777.77); // expensive freight on another buyer's load
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 500, {
      ...OPTS,
      fees: { standardPerTon: "2.00", subscriberPerTon: "1.00", foundingPerTon: "1.00" },
    });

    const co = await startCheckout(db, asBuyer(buyer), order.id, provider, URLS);
    const [att] = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.id, co.attemptId));
    expect(att.amount).toBe("28.00"); // 500 bu corn = 14 short tons x $2: neither the grain nor 7777.77 freight
    expect(att.amount).toBe(order.platformFeeAmount);
    expect(att.currency).toBe("USD");
    expect(att.providerReference).toMatch(/^mock_/);
    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.map((e) => e.type)).toContain("CHECKOUT_STARTED");
  });

  it("a retry supersedes the earlier unfinished attempt", async () => {
    const { listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    const a1 = await startCheckout(db, asBuyer(buyer), order.id, provider, URLS);
    const a2 = await startCheckout(db, asBuyer(buyer), order.id, provider, URLS);
    const rows = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.orderId, order.id));
    expect(rows.find((r) => r.id === a1.attemptId)!.status).toBe("CANCELLED");
    expect(rows.find((r) => r.id === a2.attemptId)!.status).toBe("PENDING");
  });

  it("refuses expired, cancelled, paid and foreign orders", async () => {
    const { listing } = await market();
    const buyer = await makeBuyer();
    const t0 = new Date("2026-01-01T00:00:00Z");
    const { order: stale } = await directPurchase(db, asBuyer(buyer), listing.id, 10, {
      ...OPTS,
      now: t0,
    });
    await expect(
      startCheckout(db, asBuyer(buyer), stale.id, provider, {
        ...URLS,
        now: new Date(t0.getTime() + 31 * 60_000),
      }),
    ).rejects.toMatchObject({ code: "RESERVATION_EXPIRED" });

    const { order: cancelled } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    await cancelOrder(db, asBuyer(buyer), cancelled.id);
    await expect(
      startCheckout(db, asBuyer(buyer), cancelled.id, provider, URLS),
    ).rejects.toMatchObject({ code: "NOT_PAYABLE" });

    const { order: live } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    const stranger = await makeBuyer();
    await expect(
      startCheckout(db, asBuyer(stranger), live.id, provider, URLS),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a provider failure marks the attempt FAILED and reports a safe error", async () => {
    const { listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    const broken = {
      name: "mock",
      createCheckout: async () => {
        throw new Error("provider down");
      },
      parseWebhook: provider.parseWebhook.bind(provider),
      refund: provider.refund.bind(provider),
    };
    await expect(startCheckout(db, asBuyer(buyer), order.id, broken, URLS)).rejects.toMatchObject({
      code: "PAYMENT_INIT_FAILED",
    });
    const [att] = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.orderId, order.id));
    expect(att.status).toBe("FAILED");
  });
});

// ====================================================================== webhook

async function paid() {
  const { listing } = await market(100);
  const { buyer, order } = await orderFor(listing.id, 40);
  const co = await startCheckout(db, asBuyer(buyer), order.id, provider, URLS);
  const [att] = await db
    .select()
    .from(s.paymentAttempts)
    .where(eq(s.paymentAttempts.id, co.attemptId));
  return { listing, buyer, order, att, ref: att.providerReference!, amount: att.amount };
}

describe("payment webhook processing", () => {
  it("a verified success finalizes the order: PAID and stock sold", async () => {
    const { listing, buyer, order, ref, amount, att } = await paid();
    expect(await deliver("payment.succeeded", ref, amount)).toBe("APPLIED");
    expect(await orderRow(order.id)).toMatchObject({
      orderStatus: "PAID",
      paymentStatus: "SUCCEEDED",
    });
    expect(
      (await db.select().from(s.paymentAttempts).where(eq(s.paymentAttempts.id, att.id)))[0].status,
    ).toBe("SUCCEEDED");
    const rec = await reconcileListing(db, listing.id);
    expect(rec).toMatchObject({ ok: true, sold: "40.000", reserved: "0.000" });
    expect(await getPaymentState(db, buyer.profile.id, order.id)).toMatchObject({
      paymentStatus: "SUCCEEDED",
      attemptStatus: "SUCCEEDED",
    });
  });

  it("redelivery of the same event id is a no-op", async () => {
    const { listing, order, ref, amount } = await paid();
    expect(await deliver("payment.succeeded", ref, amount, "evt_same")).toBe("APPLIED");
    expect(await deliver("payment.succeeded", ref, amount, "evt_same")).toBe("DUPLICATE");
    expect(await deliver("payment.succeeded", ref, amount, "evt_same")).toBe("DUPLICATE");
    expect((await reconcileListing(db, listing.id)).sold).toBe("40.000");
    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.filter((e) => e.type === "PAYMENT_CONFIRMED")).toHaveLength(1);
    const rows = await db
      .select()
      .from(s.paymentWebhookEvents)
      .where(eq(s.paymentWebhookEvents.providerEventId, "evt_same"));
    expect(rows).toHaveLength(1);
  });

  it("a different event id for the same payment still applies the sale only once", async () => {
    const { listing, ref, amount } = await paid();
    await deliver("payment.succeeded", ref, amount, "evt_a");
    await deliver("payment.succeeded", ref, amount, "evt_b");
    expect((await reconcileListing(db, listing.id)).sold).toBe("40.000");
  });

  it("many simultaneous deliveries apply exactly once", async () => {
    const { listing, ref, amount } = await paid();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        deliver("payment.succeeded", ref, amount, i < 3 ? "evt_dup" : `evt_${i}`),
      ),
    );
    expect(results.filter((r) => r === "APPLIED")).toHaveLength(1);
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
    expect((await reconcileListing(db, listing.id)).sold).toBe("40.000");
  });

  it("refuses to finalize when the paid amount does not match the order", async () => {
    const { order, ref } = await paid();
    expect(await deliver("payment.succeeded", ref, "0.01")).toBe("AMOUNT_MISMATCH");
    expect((await orderRow(order.id)).orderStatus).toBe("PENDING_PAYMENT");
    const audit = await db.select().from(s.auditEvents).where(eq(s.auditEvents.entityId, order.id));
    expect(audit.map((a) => a.action)).toContain("payment.amount_mismatch");
  });

  it("ignores events for unknown references", async () => {
    expect(await deliver("payment.succeeded", "mock_does_not_exist", "10.00")).toBe(
      "UNKNOWN_REFERENCE",
    );
  });

  it("a failed payment leaves the order payable; the buyer can retry and then pay", async () => {
    const { buyer, order, ref } = await paid();
    expect(await deliver("payment.failed", ref, "1.00")).toBe("FAILURE_RECORDED");
    expect(await orderRow(order.id)).toMatchObject({
      orderStatus: "PENDING_PAYMENT",
      paymentStatus: "PENDING",
    });
    const retry = await startCheckout(db, asBuyer(buyer), order.id, provider, URLS);
    const [att2] = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.id, retry.attemptId));
    expect(await deliver("payment.succeeded", att2.providerReference!, att2.amount)).toBe(
      "APPLIED",
    );
    expect((await orderRow(order.id)).orderStatus).toBe("PAID");
  });

  it("a cancelled payment is recorded without touching the order", async () => {
    const { order, ref, att } = await paid();
    expect(await deliver("payment.cancelled", ref, "1.00")).toBe("CANCELLATION_RECORDED");
    expect(
      (await db.select().from(s.paymentAttempts).where(eq(s.paymentAttempts.id, att.id)))[0].status,
    ).toBe("CANCELLED");
    expect((await orderRow(order.id)).orderStatus).toBe("PENDING_PAYMENT");
  });

  it("money received after the reservation expired is flagged for refund, never silently dropped", async () => {
    const { listing } = await market(100);
    const buyer = await makeBuyer();
    const t0 = new Date("2026-01-01T00:00:00Z");
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 30, {
      ...OPTS,
      now: t0,
    });
    const co = await startCheckout(db, asBuyer(buyer), order.id, provider, { ...URLS, now: t0 });
    const [att] = await db
      .select()
      .from(s.paymentAttempts)
      .where(eq(s.paymentAttempts.id, co.attemptId));
    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });

    expect(
      await deliver("payment.succeeded", att.providerReference!, att.amount, "evt_refund_1"),
    ).toBe("REFUND_REQUIRED");
    expect((await orderRow(order.id)).orderStatus).toBe("CANCELLED");
    expect((await reconcileListing(db, listing.id)).sold).toBe("0.000");
    const audit = await db.select().from(s.auditEvents).where(eq(s.auditEvents.entityId, order.id));
    expect(audit.map((a) => a.action)).toContain("payment.refund_required");
    const [ev] = await db
      .select()
      .from(s.paymentWebhookEvents)
      .where(eq(s.paymentWebhookEvents.providerEventId, "evt_refund_1"));
    expect(ev.error).toContain("REFUND_REQUIRED");

    // money was taken, so the seller can open the order from the "Refund needed" notification
    expect(await getFarmerOrder(db, listing.farmerProfileId, order.id)).not.toBeNull();
  });

  it("payment racing the expiry job: exactly one consistent outcome", async () => {
    for (let i = 0; i < 4; i++) {
      const { listing } = await market(100);
      const buyer = await makeBuyer();
      const t0 = new Date("2026-01-01T00:00:00Z");
      const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 30, {
        ...OPTS,
        now: t0,
      });
      const co = await startCheckout(db, asBuyer(buyer), order.id, provider, { ...URLS, now: t0 });
      const [att] = await db
        .select()
        .from(s.paymentAttempts)
        .where(eq(s.paymentAttempts.id, co.attemptId));
      await Promise.allSettled([
        deliver("payment.succeeded", att.providerReference!, att.amount),
        expireReservations(db, {
          now: new Date(t0.getTime() + 31 * 60_000),
          listingId: listing.id,
        }),
      ]);
      expect((await reconcileListing(db, listing.id)).ok).toBe(true);
      const o = await orderRow(order.id);
      expect(["PAID", "CANCELLED"]).toContain(o.orderStatus);
    }
  });
});

describe("client rule: an order only exists once it is paid (seller's view)", () => {
  const page = { page: 1, pageSize: 50 };

  it("an unpaid checkout is invisible to the seller; the same order appears once paid", async () => {
    const { farmer, listing } = await market();
    const { buyer, order } = await orderFor(listing.id);

    // reserved but unpaid: not an order for the seller
    expect((await getFarmerOrders(db, farmer.profile.id, page)).total).toBe(0);
    expect(await getFarmerOrder(db, farmer.profile.id, order.id)).toBeNull();
    expect((await getOrderCounts(db, { farmerProfileId: farmer.profile.id })).PENDING_PAYMENT).toBe(
      0,
    );

    await payFor(buyer, order.id);

    const after = await getFarmerOrders(db, farmer.profile.id, page);
    expect(after.total).toBe(1);
    expect(after.rows[0].order.id).toBe(order.id);
    expect((await getFarmerOrder(db, farmer.profile.id, order.id))?.order.orderStatus).toBe("PAID");
    expect((await getOrderCounts(db, { farmerProfileId: farmer.profile.id })).PAID).toBe(1);
  });

  it("a checkout cancelled or expired before payment never shows up for the seller", async () => {
    const { farmer, listing } = await market();
    const { buyer, order } = await orderFor(listing.id);
    await cancelOrder(db, asBuyer(buyer), order.id);
    const second = await orderFor(listing.id);
    await expireReservations(db, {
      now: new Date(Date.now() + 24 * 60 * 60_000),
      listingId: listing.id,
    });
    expect((await getFarmerOrders(db, farmer.profile.id, page)).total).toBe(0);
    expect(await getFarmerOrder(db, farmer.profile.id, second.order.id)).toBeNull();
    const counts = await getOrderCounts(db, { farmerProfileId: farmer.profile.id });
    expect(counts.CANCELLED + counts.PENDING_PAYMENT).toBe(0);
  });

  it("the buyer still sees their own unpaid checkout so they can pay it", async () => {
    const { listing } = await market();
    const { buyer } = await orderFor(listing.id);
    expect((await getOrderCounts(db, { buyerProfileId: buyer.profile.id })).PENDING_PAYMENT).toBe(
      1,
    );
  });
});
