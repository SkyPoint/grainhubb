import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { reconcileListing } from "@/server/services/inventory";
import {
  cancelOrder,
  directPurchase,
  expireReservations,
  finalizeOrderPaid,
  type PurchaseOptions,
} from "@/server/services/orders";
import { createListing } from "@/server/services/listings";
import { Tracer } from "@/server/services/trace";
import { db, makeBuyer, makeFarmer, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };

async function setup(total = 1000, price = 5) {
  const { profile: farmer } = await makeFarmer();
  const listing = await createListing(
    db,
    farmer.id,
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

async function buyers(n: number) {
  return Promise.all(Array.from({ length: n }, () => makeBuyer()));
}

const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});

async function listingRow(id: string) {
  const [row] = await db.select().from(s.listings).where(eq(s.listings.id, id));
  return row;
}

describe("directPurchase", () => {
  it("reserves stock atomically and creates order + reservation + history", async () => {
    const { listing } = await setup(1000, 5);
    const buyer = await makeBuyer();
    const { order, reservation } = await directPurchase(db, asBuyer(buyer), listing.id, 250, OPTS);

    expect(order.orderStatus).toBe("PENDING_PAYMENT");
    expect(order.paymentStatus).toBe("PENDING");
    expect(order.purchasedQuantity).toBe("250.000");
    expect(order.agreedPricePerBushel).toBe("5.0000");
    expect(order.commodityTotal).toBe("1250.00");
    expect(order.checkoutTotal).toBe("1250.00");
    expect(order.selectedTransportationBidId).toBeNull();
    expect(reservation.status).toBe("ACTIVE");
    expect(reservation.orderId).toBe(order.id);
    expect(reservation.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);

    const l = await listingRow(listing.id);
    expect(l).toMatchObject({
      availableQuantity: "750.000",
      reservedQuantity: "250.000",
      soldQuantity: "0.000",
    });

    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.map((e) => e.type).sort()).toEqual(["INVENTORY_RESERVED", "ORDER_CREATED"]);
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("adds the configured platform fee but never any transportation amount", async () => {
    const { listing } = await setup(1000, 4);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 500, {
      ...OPTS,
      fees: { standardPerTon: "2.00", subscriberPerTon: "1.00", foundingPerTon: "1.00" },
    });
    expect(order.commodityTotal).toBe("2000.00");
    // 500 bu of corn x 56 lb = 14 short tons x $2.00
    expect(order).toMatchObject({ feeTons: "14.000", feeTier: "STANDARD" });
    expect(order.platformFeeAmount).toBe("28.00");
    expect(order.checkoutTotal).toBe("2028.00");
  });

  it("allows the exact remaining stock and then rejects further purchases", async () => {
    const { listing } = await setup(100);
    const [a, b] = await buyers(2);
    await directPurchase(db, asBuyer(a), listing.id, 100, OPTS);
    await expect(directPurchase(db, asBuyer(b), listing.id, 1, OPTS)).rejects.toMatchObject({
      code: "LISTING_UNAVAILABLE",
    });
  });

  it("rejects over-quantity, zero and unknown listings without changing anything", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    await expect(
      directPurchase(db, asBuyer(buyer), listing.id, 100.001, OPTS),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_QUANTITY",
    });
    await expect(directPurchase(db, asBuyer(buyer), listing.id, 0, OPTS)).rejects.toMatchObject({
      code: "INVALID_QUANTITY",
    });
    await expect(
      directPurchase(db, asBuyer(buyer), "00000000-0000-4000-8000-000000000000", 1, OPTS),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const l = await listingRow(listing.id);
    expect(l.availableQuantity).toBe("100.000");
    const orders = await db.select().from(s.orders).where(eq(s.orders.listingId, listing.id));
    expect(orders).toHaveLength(0);
  });

  it("records an explainable trace when a tracer is supplied", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const t = new Tracer();
    await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS, t);
    const messages = t.steps.map((x) => x.message).join("\n");
    expect(messages).toContain("BEGIN");
    expect(messages).toContain("FOR UPDATE");
    expect(messages).toContain("INSERT orders");
    expect(messages).toContain("COMMIT");
    expect(t.steps[0].at).toBeLessThanOrEqual(t.steps.at(-1)!.at);
  });
});

describe("concurrency: no overselling", () => {
  it("20 buyers x 100 bu on a 1000 bu listing: exactly 10 win, stock reaches zero, ledger reconciles", async () => {
    const { listing } = await setup(1000);
    const bs = await buyers(20);
    const results = await Promise.allSettled(
      bs.map((b) => directPurchase(db, asBuyer(b), listing.id, 100, OPTS)),
    );
    const wins = results.filter((r) => r.status === "fulfilled");
    const losses = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];

    expect(wins).toHaveLength(10);
    expect(losses).toHaveLength(10);
    // Losers get a safe, typed "not enough stock / unavailable" result, never a crash.
    for (const l of losses) {
      expect(["INSUFFICIENT_QUANTITY", "LISTING_UNAVAILABLE"]).toContain(l.reason.code);
    }
    const l = await listingRow(listing.id);
    expect(l).toMatchObject({ availableQuantity: "0.000", reservedQuantity: "1000.000" });
    const rec = await reconcileListing(db, listing.id);
    expect(rec.ok).toBe(true);
    expect(rec.ledgerReserved).toBe("1000.000");
  });

  it("two buyers race for the last 100 bushels: exactly one gets them", async () => {
    for (let round = 0; round < 5; round++) {
      const { listing } = await setup(100);
      const [a, b] = await buyers(2);
      const results = await Promise.allSettled([
        directPurchase(db, asBuyer(a), listing.id, 100, OPTS),
        directPurchase(db, asBuyer(b), listing.id, 100, OPTS),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect((await reconcileListing(db, listing.id)).ok).toBe(true);
    }
  });

  it("random mixed-size purchases never break the invariant", async () => {
    const { listing } = await setup(500);
    const bs = await buyers(25);
    const sizes = bs.map((_, i) => 5 + ((i * 37) % 60)); // deterministic "random" 5..64
    await Promise.allSettled(
      bs.map((b, i) => directPurchase(db, asBuyer(b), listing.id, sizes[i], OPTS)),
    );
    const rec = await reconcileListing(db, listing.id);
    expect(rec.ok).toBe(true);
    expect(Number(rec.available)).toBeGreaterThanOrEqual(0);
    const orders = await db.select().from(s.orders).where(eq(s.orders.listingId, listing.id));
    const sum = orders.reduce((n, o) => n + Number(o.purchasedQuantity), 0);
    expect(sum).toBe(Number(rec.reserved));
    expect(sum).toBeLessThanOrEqual(500);
  });
});

describe("cancelOrder", () => {
  it("releases the reservation back to available stock", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);
    await cancelOrder(db, asBuyer(buyer), order.id);

    const l = await listingRow(listing.id);
    expect(l).toMatchObject({ availableQuantity: "100.000", reservedQuantity: "0.000" });
    const [o] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o).toMatchObject({ orderStatus: "CANCELLED", paymentStatus: "CANCELLED" });
    const [r] = await db
      .select()
      .from(s.inventoryReservations)
      .where(eq(s.inventoryReservations.orderId, order.id));
    expect(r.status).toBe("RELEASED");
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("only the owning buyer can cancel, and only once", async () => {
    const { listing } = await setup(100);
    const [owner, other] = await buyers(2);
    const { order } = await directPurchase(db, asBuyer(owner), listing.id, 10, OPTS);
    await expect(cancelOrder(db, asBuyer(other), order.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await cancelOrder(db, asBuyer(owner), order.id);
    await expect(cancelOrder(db, asBuyer(owner), order.id)).rejects.toMatchObject({
      code: "NOT_CANCELLABLE",
    });
    expect((await listingRow(listing.id)).availableQuantity).toBe("100.000");
  });
});

describe("reservation expiry", () => {
  it("releases overdue reservations, cancels their orders and is idempotent", async () => {
    const { listing } = await setup(100);
    const [a, b] = await buyers(2);
    const t0 = new Date("2026-01-01T10:00:00Z");
    const { order: o1 } = await directPurchase(db, asBuyer(a), listing.id, 30, {
      ...OPTS,
      now: t0,
    });
    const { order: o2 } = await directPurchase(db, asBuyer(b), listing.id, 20, {
      ...OPTS,
      reservationMinutes: 600,
      now: t0,
    });

    // 31 minutes later: only the 30-minute reservation is overdue.
    const later = new Date(t0.getTime() + 31 * 60_000);
    const first = await expireReservations(db, { now: later, listingId: listing.id });
    expect(first).toEqual({ expired: 1, skipped: 0 });

    const l = await listingRow(listing.id);
    expect(l).toMatchObject({ availableQuantity: "80.000", reservedQuantity: "20.000" });
    const [x1] = await db.select().from(s.orders).where(eq(s.orders.id, o1.id));
    const [x2] = await db.select().from(s.orders).where(eq(s.orders.id, o2.id));
    expect(x1).toMatchObject({ orderStatus: "CANCELLED", paymentStatus: "EXPIRED" });
    expect(x2.orderStatus).toBe("PENDING_PAYMENT");

    const again = await expireReservations(db, { now: later, listingId: listing.id });
    expect(again.expired).toBe(0);
    expect((await listingRow(listing.id)).availableQuantity).toBe("80.000");
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("two overlapping expiry runs release the stock exactly once", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const t0 = new Date("2026-01-01T10:00:00Z");
    await directPurchase(db, asBuyer(buyer), listing.id, 60, { ...OPTS, now: t0 });
    const later = new Date(t0.getTime() + 60 * 60_000);
    const runs = await Promise.all([
      expireReservations(db, { now: later, listingId: listing.id }),
      expireReservations(db, { now: later, listingId: listing.id }),
      expireReservations(db, { now: later, listingId: listing.id }),
    ]);
    expect(runs.reduce((n, r) => n + r.expired, 0)).toBe(1);
    expect((await listingRow(listing.id)).availableQuantity).toBe("100.000");
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("never expires a paid order", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const t0 = new Date("2026-01-01T10:00:00Z");
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 50, {
      ...OPTS,
      now: t0,
    });
    await finalizeOrderPaid(db, order.id);
    const res = await expireReservations(db, {
      now: new Date(t0.getTime() + 999 * 60_000),
      listingId: listing.id,
    });
    expect(res.expired).toBe(0);
    expect(await listingRow(listing.id)).toMatchObject({
      soldQuantity: "50.000",
      reservedQuantity: "0.000",
    });
  });
});

describe("finalizeOrderPaid (payment success)", () => {
  it("commits reserved to sold, marks PAID and updates listing status", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);
    const res = await finalizeOrderPaid(db, order.id, { providerReference: "pi_test_1" });
    expect(res.applied).toBe(true);
    expect(res.order).toMatchObject({ orderStatus: "PAID", paymentStatus: "SUCCEEDED" });

    const l = await listingRow(listing.id);
    expect(l).toMatchObject({
      availableQuantity: "60.000",
      reservedQuantity: "0.000",
      soldQuantity: "40.000",
      status: "PARTIALLY_SOLD",
    });
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("becomes SOLD when the last reserved bushels are paid", async () => {
    const { listing } = await setup(100);
    const [a, b] = await buyers(2);
    const o1 = (await directPurchase(db, asBuyer(a), listing.id, 60, OPTS)).order;
    const o2 = (await directPurchase(db, asBuyer(b), listing.id, 40, OPTS)).order;
    await finalizeOrderPaid(db, o1.id);
    expect((await listingRow(listing.id)).status).toBe("PARTIALLY_SOLD");
    await finalizeOrderPaid(db, o2.id);
    expect(await listingRow(listing.id)).toMatchObject({ status: "SOLD", soldQuantity: "100.000" });
  });

  it("is idempotent: duplicate and concurrent callbacks apply the sale exactly once", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);
    const results = await Promise.all([
      finalizeOrderPaid(db, order.id),
      finalizeOrderPaid(db, order.id),
      finalizeOrderPaid(db, order.id),
      finalizeOrderPaid(db, order.id),
    ]);
    expect(results.filter((r) => r.applied)).toHaveLength(1);
    const l = await listingRow(listing.id);
    expect(l.soldQuantity).toBe("40.000");
    const events = await db.select().from(s.orderEvents).where(eq(s.orderEvents.orderId, order.id));
    expect(events.filter((e) => e.type === "PAYMENT_CONFIRMED")).toHaveLength(1);
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("refuses to finalize an expired or cancelled order", async () => {
    const { listing } = await setup(100);
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);
    await cancelOrder(db, asBuyer(buyer), order.id);
    await expect(finalizeOrderPaid(db, order.id)).rejects.toMatchObject({ code: "ORDER_CLOSED" });
    expect((await listingRow(listing.id)).soldQuantity).toBe("0.000");
  });

  it("a payment racing the expiry job: exactly one outcome, stock stays consistent", async () => {
    for (let i = 0; i < 5; i++) {
      const { listing } = await setup(100);
      const buyer = await makeBuyer();
      const t0 = new Date("2026-01-01T10:00:00Z");
      const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 50, {
        ...OPTS,
        now: t0,
      });
      await Promise.allSettled([
        finalizeOrderPaid(db, order.id),
        expireReservations(db, {
          now: new Date(t0.getTime() + 999 * 60_000),
          listingId: listing.id,
        }),
      ]);
      const [o] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
      expect(["PAID", "CANCELLED"]).toContain(o.orderStatus);
      const l = await listingRow(listing.id);
      if (o.orderStatus === "PAID")
        expect(l).toMatchObject({ soldQuantity: "50.000", availableQuantity: "50.000" });
      else expect(l).toMatchObject({ soldQuantity: "0.000", availableQuantity: "100.000" });
      expect((await reconcileListing(db, listing.id)).ok).toBe(true);
    }
  });
});
