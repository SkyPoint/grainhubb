import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { reconcileListing } from "@/server/services/inventory";
import {
  cancelOffer,
  getBuyerOffers,
  getFarmerOffers,
  respondToOffer,
  submitOffer,
} from "@/server/services/offers";
import {
  cancelOrder,
  directPurchase,
  expireReservations,
  finalizeOrderPaid,
  type PurchaseOptions,
} from "@/server/services/orders";
import { cancelListing, createListing } from "@/server/services/listings";
import { db, makeBuyer, makeFarmer, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };

async function setup(total = 1000, price = 5) {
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
  return { farmer: { profileId: farmer.profile.id, userId: farmer.user.id }, listing };
}
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});
const listingRow = async (id: string) =>
  (await db.select().from(s.listings).where(eq(s.listings.id, id)))[0];

describe("submitOffer", () => {
  it("creates a PENDING offer and reserves nothing", async () => {
    const { listing } = await setup();
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4.5,
      quantity: 200,
    });
    expect(o).toMatchObject({
      status: "PENDING",
      proposedPricePerBushel: "4.5000",
      requestedQuantity: "200.000",
    });
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "1000.000",
      reservedQuantity: "0.000",
    });
  });

  it("must be strictly below asking and within available stock", async () => {
    const { listing } = await setup(100, 5);
    const buyer = await makeBuyer();
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 5, quantity: 10 }),
    ).rejects.toMatchObject({
      code: "OFFER_NOT_BELOW_ASKING",
    });
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 6, quantity: 10 }),
    ).rejects.toMatchObject({
      code: "OFFER_NOT_BELOW_ASKING",
    });
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 4, quantity: 101 }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_QUANTITY",
    });
  });

  it("allows several open offers by the same buyer on one listing, each withdrawable", async () => {
    const { listing } = await setup();
    const buyer = await makeBuyer();
    const offers = await Promise.all(
      [4.1, 4.2, 4.3].map((p) =>
        submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: p, quantity: 10 }),
      ),
    );
    expect(offers).toHaveLength(3);
    await cancelOffer(db, buyer.profile.id, offers[1].id);
    const rows = await db.select().from(s.offers).where(eq(s.offers.listingId, listing.id));
    expect(rows.filter((o) => o.status === "PENDING")).toHaveLength(2);
  });

  it("can be withdrawn by its buyer at any time before it is accepted", async () => {
    const { listing } = await setup();
    const [buyer, other] = [await makeBuyer(), await makeBuyer()];
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    await expect(cancelOffer(db, other.profile.id, o.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect((await cancelOffer(db, buyer.profile.id, o.id)).status).toBe("CANCELLED");
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 4.2, quantity: 10 }),
    ).resolves.toBeDefined();
  });
});

describe("respondToOffer: decline", () => {
  it("marks DECLINED and reserves nothing", async () => {
    const { farmer, listing } = await setup();
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 300,
    });
    const res = await respondToOffer(db, farmer, o.id, "DECLINE", OPTS);
    expect(res.offer.status).toBe("DECLINED");
    expect(res.order).toBeNull();
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "1000.000",
      reservedQuantity: "0.000",
    });
    const orders = await db.select().from(s.orders).where(eq(s.orders.listingId, listing.id));
    expect(orders).toHaveLength(0);
  });
});

describe("respondToOffer: accept", () => {
  it("reserves the requested bushels at the OFFER price and links order + reservation", async () => {
    const { farmer, listing } = await setup(1000, 5);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4.25,
      quantity: 400,
    });
    const { offer, order } = await respondToOffer(db, farmer, o.id, "ACCEPT", OPTS);

    expect(offer.status).toBe("ACCEPTED");
    expect(order).toMatchObject({
      offerId: o.id,
      agreedPricePerBushel: "4.2500",
      purchasedQuantity: "400.000",
      commodityTotal: "1700.00",
      orderStatus: "PENDING_PAYMENT",
    });
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "600.000",
      reservedQuantity: "400.000",
    });
    const [res] = await db
      .select()
      .from(s.inventoryReservations)
      .where(eq(s.inventoryReservations.orderId, order!.id));
    expect(res).toMatchObject({ status: "ACTIVE", offerId: o.id });
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("fails safely when stock is no longer sufficient: nothing written, offer stays PENDING", async () => {
    const { farmer, listing } = await setup(100, 5);
    const [offerBuyer, rival] = [await makeBuyer(), await makeBuyer()];
    const o = await submitOffer(db, offerBuyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 80,
    });
    await directPurchase(db, asBuyer(rival), listing.id, 50, OPTS); // only 50 left now

    await expect(respondToOffer(db, farmer, o.id, "ACCEPT", OPTS)).rejects.toMatchObject({
      code: "INSUFFICIENT_QUANTITY",
    });
    const [after] = await db.select().from(s.offers).where(eq(s.offers.id, o.id));
    expect(after.status).toBe("PENDING");
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "50.000",
      reservedQuantity: "50.000",
    });
    const orders = await db.select().from(s.orders).where(eq(s.orders.listingId, listing.id));
    expect(orders).toHaveLength(1); // only the rival's
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
    // The farmer can still decline it.
    await expect(respondToOffer(db, farmer, o.id, "DECLINE", OPTS)).resolves.toBeDefined();
  });

  it("two simultaneous accepts of the same offer create exactly one order", async () => {
    const { farmer, listing } = await setup(1000);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 100,
    });
    const results = await Promise.allSettled([
      respondToOffer(db, farmer, o.id, "ACCEPT", OPTS),
      respondToOffer(db, farmer, o.id, "ACCEPT", OPTS),
      respondToOffer(db, farmer, o.id, "ACCEPT", OPTS),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected") as PromiseRejectedResult[]) {
      expect(r.reason.code).toBe("OFFER_ALREADY_HANDLED");
    }
    const orders = await db.select().from(s.orders).where(eq(s.orders.offerId, o.id));
    expect(orders).toHaveLength(1);
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "900.000",
      reservedQuantity: "100.000",
    });
  });

  it("accept racing a direct purchase for the last bushels: exactly one wins", async () => {
    for (let i = 0; i < 5; i++) {
      const { farmer, listing } = await setup(100);
      const [offerBuyer, rival] = [await makeBuyer(), await makeBuyer()];
      const o = await submitOffer(db, offerBuyer.profile.id, listing.id, {
        pricePerBushel: 4,
        quantity: 100,
      });
      const results = await Promise.allSettled([
        respondToOffer(db, farmer, o.id, "ACCEPT", OPTS),
        directPurchase(db, asBuyer(rival), listing.id, 100, OPTS),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rec = await reconcileListing(db, listing.id);
      expect(rec.ok).toBe(true);
      expect(rec.ledgerReserved).toBe("100.000");
    }
  });

  it("only the listing's own farmer can respond (others see not found)", async () => {
    const { listing } = await setup();
    const stranger = await makeFarmer();
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    await expect(
      respondToOffer(
        db,
        { profileId: stranger.profile.id, userId: stranger.user.id },
        o.id,
        "ACCEPT",
        OPTS,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("an already-declined offer cannot be accepted later", async () => {
    const { farmer, listing } = await setup();
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    await respondToOffer(db, farmer, o.id, "DECLINE", OPTS);
    await expect(respondToOffer(db, farmer, o.id, "ACCEPT", OPTS)).rejects.toMatchObject({
      code: "OFFER_ALREADY_HANDLED",
    });
  });
});

describe("accepted offer lifecycle", () => {
  it("buyer cancelling the order releases stock and cancels the offer", async () => {
    const { farmer, listing } = await setup(100);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 60,
    });
    const { order } = await respondToOffer(db, farmer, o.id, "ACCEPT", OPTS);
    await expect(cancelOffer(db, buyer.profile.id, o.id)).rejects.toMatchObject({
      code: "OFFER_NOT_PENDING",
    });

    await cancelOrder(db, asBuyer(buyer), order!.id);
    expect(await listingRow(listing.id)).toMatchObject({
      availableQuantity: "100.000",
      reservedQuantity: "0.000",
    });
    const [after] = await db.select().from(s.offers).where(eq(s.offers.id, o.id));
    expect(after.status).toBe("CANCELLED");
  });

  it("expiry releases stock and marks the offer EXPIRED", async () => {
    const { farmer, listing } = await setup(100);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 60,
    });
    const t0 = new Date("2026-02-01T08:00:00Z");
    await respondToOffer(db, farmer, o.id, "ACCEPT", { ...OPTS, now: t0 });
    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });
    expect((await listingRow(listing.id)).availableQuantity).toBe("100.000");
    const [after] = await db.select().from(s.offers).where(eq(s.offers.id, o.id));
    expect(after.status).toBe("EXPIRED");
  });

  it("paying an accepted-offer order commits the stock at the negotiated price", async () => {
    const { farmer, listing } = await setup(100, 5);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 100,
    });
    const { order } = await respondToOffer(db, farmer, o.id, "ACCEPT", OPTS);
    await finalizeOrderPaid(db, order!.id);
    expect(await listingRow(listing.id)).toMatchObject({ status: "SOLD", soldQuantity: "100.000" });
    const [paid] = await db.select().from(s.orders).where(eq(s.orders.id, order!.id));
    expect(paid.commodityTotal).toBe("400.00");
  });

  it("cancelling the listing cancels only the unpurchased part; the accepted offer's order survives", async () => {
    const { farmer, listing } = await setup(100);
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    const { order } = await respondToOffer(db, farmer, o.id, "ACCEPT", OPTS);
    const res = await cancelListing(db, farmer.profileId, listing.id);
    expect(res.kind).toBe("REMAINDER");
    expect(res.listing).toMatchObject({ totalQuantity: "10.000", availableQuantity: "0.000" });
    expect(
      (await db.select().from(s.orders).where(eq(s.orders.id, order!.id)))[0].orderStatus,
    ).toBe("PENDING_PAYMENT");
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });
});

describe("offer queries", () => {
  it("buyer and farmer inboxes are scoped to their own records", async () => {
    const { farmer, listing } = await setup();
    const other = await setup();
    const [b1, b2] = [await makeBuyer(), await makeBuyer()];
    await submitOffer(db, b1.profile.id, listing.id, { pricePerBushel: 4, quantity: 10 });
    await submitOffer(db, b2.profile.id, other.listing.id, { pricePerBushel: 4, quantity: 10 });

    const mine = await getBuyerOffers(db, b1.profile.id, { page: 1, pageSize: 10 });
    expect(mine.rows.map((r) => r.listing.id)).toEqual([listing.id]);

    const inbox = await getFarmerOffers(db, farmer.profileId, { page: 1, pageSize: 10 });
    expect(inbox.rows.map((r) => r.listing.id)).toEqual([listing.id]);
    expect(inbox.rows[0].party).toBe("Test Buyer");
    // Farmers see a display name only, never the buyer's phone.
    expect(JSON.stringify(inbox.rows[0])).not.toMatch(/555-0200/);
  });
});
