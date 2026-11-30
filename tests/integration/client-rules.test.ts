import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { reconcileListing } from "@/server/services/inventory";
import {
  cancelListing,
  createListing,
  updateListing,
  searchMarketplace,
} from "@/server/services/listings";
import { placeBid } from "@/server/services/bids";
import { respondToOffer, submitOffer } from "@/server/services/offers";
import {
  directPurchase,
  expireReservations,
  finalizeOrderPaid,
  type PurchaseOptions,
} from "@/server/services/orders";
import {
  createReview,
  getOrderReviewState,
  getRatingSummary,
  getReviewsForTarget,
} from "@/server/services/reviews";
import { getBuyerOrder } from "@/server/services/orders";
import { processPaymentEvent } from "@/server/services/payments";
import {
  getFreightStatus,
  requestFreightQuotes,
  selectTransport,
} from "@/server/services/transport-selection";
import { marketplaceQuerySchema, type ListingFormInput } from "@/features/listings/schemas";
import { DESTINATION, db, makeBuyer, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

const OPTS: PurchaseOptions = { reservationMinutes: 30, fees: NO_FEES };
const asBuyer = (b: Awaited<ReturnType<typeof makeBuyer>>) => ({
  profileId: b.profile.id,
  userId: b.user.id,
});

let n = 0;
const form = (over: Partial<ListingFormInput> = {}): ListingFormInput => ({
  commodityType: `Crop${Date.now()}x${++n}`,
  gradeQuality: "No. 2",
  totalQuantity: 1000,
  askingPricePerBushel: 5,
  location: "Ames, IA",
  pickupAvailability: "Weekdays",
  ...over,
});

async function setup(over: Partial<ListingFormInput> = {}) {
  const farmer = await makeFarmer();
  const listing = await createListing(db, farmer.profile.id, form(over), {
    requireApproval: false,
  });
  return { farmer, listing, farmerCtx: { profileId: farmer.profile.id, userId: farmer.user.id } };
}

const listingRow = async (id: string) =>
  (await db.select().from(s.listings).where(eq(s.listings.id, id)))[0];
const orderRow = async (id: string) =>
  (await db.select().from(s.orders).where(eq(s.orders.id, id)))[0];

// ====================================================================== C1: listings

describe("seller-set minimum purchase quantity", () => {
  it("is stored and enforced on direct purchases", async () => {
    const { listing } = await setup({ minPurchaseQuantity: 200 });
    expect(listing.minPurchaseQuantity).toBe("200.000");
    const buyer = await makeBuyer();
    await expect(directPurchase(db, asBuyer(buyer), listing.id, 199, OPTS)).rejects.toMatchObject({
      code: "BELOW_MINIMUM",
    });
    await expect(directPurchase(db, asBuyer(buyer), listing.id, 200, OPTS)).resolves.toBeDefined();
  });

  it("lets a buyer take the whole remainder even when it is below the minimum", async () => {
    const { listing } = await setup({ totalQuantity: 300, minPurchaseQuantity: 200 });
    const [a, b] = [await makeBuyer(), await makeBuyer()];
    await directPurchase(db, asBuyer(a), listing.id, 250, OPTS); // 50 left
    await expect(directPurchase(db, asBuyer(b), listing.id, 20, OPTS)).rejects.toMatchObject({
      code: "BELOW_MINIMUM",
    });
    await expect(directPurchase(db, asBuyer(b), listing.id, 50, OPTS)).resolves.toBeDefined();
  });

  it("applies to offers", async () => {
    const { listing } = await setup({ minPurchaseQuantity: 200 });
    const buyer = await makeBuyer();
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 4, quantity: 100 }),
    ).rejects.toMatchObject({ code: "BELOW_MINIMUM" });
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 4, quantity: 200 }),
    ).resolves.toBeDefined();
  });

  it("cannot exceed the listing size, and can be changed or removed on edit", async () => {
    const { farmer, listing } = await setup({ totalQuantity: 500, minPurchaseQuantity: 100 });
    await expect(
      updateListing(
        db,
        farmer.profile.id,
        listing.id,
        form({ totalQuantity: 500, minPurchaseQuantity: 600 }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_MINIMUM" });
    const { listing: edited } = await updateListing(db, farmer.profile.id, listing.id, {
      ...form({ totalQuantity: 500 }),
      commodityType: listing.commodityType,
      minPurchaseQuantity: undefined,
    });
    expect(edited.minPurchaseQuantity).toBeNull();
  });

  it("the database also refuses an invalid minimum", async () => {
    const { listing } = await setup({ totalQuantity: 100 });
    await expect(
      db
        .update(s.listings)
        .set({ minPurchaseQuantity: "101" })
        .where(eq(s.listings.id, listing.id)),
    ).rejects.toThrow();
  });
});

describe("once a purchase is made its price is locked", () => {
  it("changing the asking price later never changes an existing order", async () => {
    const { farmer, listing } = await setup({ askingPricePerBushel: 5 });
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 100, OPTS);
    expect(order.agreedPricePerBushel).toBe("5.0000");

    await updateListing(db, farmer.profile.id, listing.id, {
      ...form({ askingPricePerBushel: 9 }),
      commodityType: listing.commodityType,
      totalQuantity: 1000,
    });
    const after = await orderRow(order.id);
    expect(after.agreedPricePerBushel).toBe("5.0000");
    expect(after.commodityTotal).toBe("500.00");

    const { order: next } = await directPurchase(
      db,
      asBuyer(await makeBuyer()),
      listing.id,
      10,
      OPTS,
    );
    expect(next.agreedPricePerBushel).toBe("9.0000"); // new purchases use the new price
  });
});

describe("farmer cancels only the unpurchased portion", () => {
  it("shrinks the listing to what is purchased/reserved and closes sales; orders are untouched", async () => {
    const { farmer, listing } = await setup({ totalQuantity: 1000 });
    const [a, b, c] = [await makeBuyer(), await makeBuyer(), await makeBuyer()];
    const sold = await directPurchase(db, asBuyer(a), listing.id, 100, OPTS);
    await finalizeOrderPaid(db, sold.order.id);
    const reserved = await directPurchase(db, asBuyer(b), listing.id, 200, OPTS);
    const offerBuyer = c;
    const pendingOffer = await submitOffer(db, offerBuyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 50,
    });
    await requestFreightQuotes(db, asBuyer(a), sold.order.id, DESTINATION);
    const carrier = await makeTransport();
    const bid = await placeBid(db, carrier.profile.id, sold.order.id, {
      quotedAmount: 500,
      notes: undefined,
    });

    const res = await cancelListing(db, farmer.profile.id, listing.id);
    expect(res.kind).toBe("REMAINDER");
    expect(res.listing).toMatchObject({
      totalQuantity: "300.000",
      availableQuantity: "0.000",
      reservedQuantity: "200.000",
      soldQuantity: "100.000",
      salesClosed: true,
      status: "PARTIALLY_SOLD", // still waiting on the reserved order
    });
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);

    // purchased quantities and their orders are untouched
    expect((await orderRow(sold.order.id)).orderStatus).toBe("PAID");
    expect((await orderRow(reserved.order.id)).orderStatus).toBe("PENDING_PAYMENT");
    // the open offer can no longer be fulfilled; freight on the paid order is unaffected
    expect(
      (await db.select().from(s.offers).where(eq(s.offers.id, pendingOffer.id)))[0].status,
    ).toBe("CANCELLED");
    expect(
      (await db.select().from(s.transportationBids).where(eq(s.transportationBids.id, bid.id)))[0]
        .status,
    ).toBe("ACTIVE");

    // nothing more can be bought, and it leaves the marketplace
    await expect(
      directPurchase(db, asBuyer(await makeBuyer()), listing.id, 1, OPTS),
    ).rejects.toMatchObject({
      code: "LISTING_UNAVAILABLE",
    });
    const found = await searchMarketplace(
      db,
      marketplaceQuerySchema.parse({ q: listing.commodityType }),
    );
    expect(found.total).toBe(0);
    // and the remainder cannot be cancelled twice
    await expect(cancelListing(db, farmer.profile.id, listing.id)).rejects.toMatchObject({
      code: "NOT_CANCELLABLE",
    });
  });

  it("a reservation that later expires does NOT put bushels back on sale", async () => {
    const { farmer, listing } = await setup({ totalQuantity: 1000 });
    const buyer = await makeBuyer();
    const t0 = new Date("2026-01-01T00:00:00Z");
    await directPurchase(db, asBuyer(buyer), listing.id, 200, { ...OPTS, now: t0 });
    await cancelListing(db, farmer.profile.id, listing.id); // total -> 200, sales closed

    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });
    const l = await listingRow(listing.id);
    expect(l).toMatchObject({
      totalQuantity: "0.000",
      availableQuantity: "0.000",
      reservedQuantity: "0.000",
      soldQuantity: "0.000",
      status: "CANCELLED",
    });
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("paying the reserved order after the remainder was cancelled finishes the listing as SOLD", async () => {
    const { farmer, listing } = await setup({ totalQuantity: 500 });
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 100, OPTS);
    await cancelListing(db, farmer.profile.id, listing.id);
    await finalizeOrderPaid(db, order.id);
    expect(await listingRow(listing.id)).toMatchObject({
      status: "SOLD",
      soldQuantity: "100.000",
      totalQuantity: "100.000",
    });
    expect((await reconcileListing(db, listing.id)).ok).toBe(true);
  });

  it("an untouched listing is still cancelled whole (kind FULL)", async () => {
    const { farmer, listing } = await setup();
    const res = await cancelListing(db, farmer.profile.id, listing.id);
    expect(res.kind).toBe("FULL");
    expect(res.listing.status).toBe("CANCELLED");
  });

  it("refuses when everything left is already purchased or reserved", async () => {
    const { farmer, listing } = await setup({ totalQuantity: 100 });
    await directPurchase(db, asBuyer(await makeBuyer()), listing.id, 100, OPTS);
    await expect(cancelListing(db, farmer.profile.id, listing.id)).rejects.toMatchObject({
      code: "NOTHING_UNPURCHASED",
    });
  });

  it("concurrent purchases and a remainder cancel keep the books balanced", async () => {
    for (let i = 0; i < 4; i++) {
      const { farmer, listing } = await setup({ totalQuantity: 100 });
      const buyers = await Promise.all([makeBuyer(), makeBuyer(), makeBuyer()]);
      await Promise.allSettled([
        ...buyers.map((b) => directPurchase(db, asBuyer(b), listing.id, 30, OPTS)),
        cancelListing(db, farmer.profile.id, listing.id),
      ]);
      expect((await reconcileListing(db, listing.id)).ok).toBe(true);
    }
  });
});

// ====================================================================== C2: offers

describe("offers: several open, never expire, selected one proceeds", () => {
  it("a buyer may hold multiple open offers, and the farmer may accept any of them", async () => {
    const { listing, farmerCtx } = await setup();
    const buyer = await makeBuyer();
    const o1 = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4.1,
      quantity: 100,
    });
    const o2 = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4.4,
      quantity: 100,
    });
    const { order } = await respondToOffer(db, farmerCtx, o2.id, "ACCEPT", OPTS);
    expect(order!.agreedPricePerBushel).toBe("4.4000");
    expect((await db.select().from(s.offers).where(eq(s.offers.id, o1.id)))[0].status).toBe(
      "PENDING",
    );
  });

  it("offers never expire on their own", async () => {
    const { listing } = await setup();
    const buyer = await makeBuyer();
    const o = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    await expireReservations(db, { now: new Date("2099-01-01T00:00:00Z"), listingId: listing.id });
    expect((await db.select().from(s.offers).where(eq(s.offers.id, o.id)))[0].status).toBe(
      "PENDING",
    );
  });

  it("an accepted offer is held only for the normal checkout window (no separate long window)", async () => {
    const { listing, farmerCtx } = await setup();
    const buyer = await makeBuyer();
    const offer = await submitOffer(db, buyer.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 10,
    });
    const t0 = new Date("2026-03-01T00:00:00Z");
    const { order } = await respondToOffer(db, farmerCtx, offer.id, "ACCEPT", {
      ...OPTS,
      now: t0,
    });
    const [res] = await db
      .select()
      .from(s.inventoryReservations)
      .where(eq(s.inventoryReservations.orderId, order!.id));
    expect(res.expiresAt.getTime() - t0.getTime()).toBe(30 * 60_000);

    const { reservation } = await directPurchase(db, asBuyer(await makeBuyer()), listing.id, 10, {
      ...OPTS,
      now: t0,
    });
    expect(reservation.expiresAt.getTime() - t0.getTime()).toBe(30 * 60_000); // same window as an accepted offer
  });

  it("when the listing sells out, leftover pending offers are closed", async () => {
    const { listing, farmerCtx } = await setup({ totalQuantity: 100 });
    const [a, b] = [await makeBuyer(), await makeBuyer()];
    const winning = await submitOffer(db, a.profile.id, listing.id, {
      pricePerBushel: 4.5,
      quantity: 100,
    });
    const losing = await submitOffer(db, b.profile.id, listing.id, {
      pricePerBushel: 4,
      quantity: 100,
    });
    const { order } = await respondToOffer(db, farmerCtx, winning.id, "ACCEPT", OPTS);
    await expect(respondToOffer(db, farmerCtx, losing.id, "ACCEPT", OPTS)).rejects.toMatchObject({
      code: "LISTING_UNAVAILABLE",
    });
    await finalizeOrderPaid(db, order!.id);
    expect((await db.select().from(s.offers).where(eq(s.offers.id, losing.id)))[0].status).toBe(
      "CANCELLED",
    );
  });

  it("there is no minimum offer floor (only: below asking)", async () => {
    const { listing } = await setup({ askingPricePerBushel: 5 });
    const buyer = await makeBuyer();
    await expect(
      submitOffer(db, buyer.profile.id, listing.id, { pricePerBushel: 0.01, quantity: 10 }),
    ).resolves.toBeDefined();
  });
});

// ====================================================================== reviews

async function paidOrder(withCarrier = false) {
  const { listing } = await setup({ totalQuantity: 100 });
  const buyer = await makeBuyer();
  const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 40, OPTS);
  let carrier: Awaited<ReturnType<typeof makeTransport>> | null = null;
  await finalizeOrderPaid(db, order.id);
  if (withCarrier) {
    carrier = await makeTransport();
    await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
    const bid = await placeBid(db, carrier.profile.id, order.id, {
      quotedAmount: 400,
      notes: undefined,
    });
    await selectTransport(db, asBuyer(buyer), order.id, bid.id);
  }
  return { listing, buyer, order, carrier };
}

describe("verified reviews (after the purchase is paid)", () => {
  it("are not available before payment", async () => {
    const { listing } = await setup();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    await expect(
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 5 }),
    ).rejects.toMatchObject({ code: "NOT_COMPLETED" });
    expect((await getOrderReviewState(db, buyer.profile.id, order.id))!.open).toBe(false);
  });

  it("the buyer reviews the seller once per order; duplicates are rejected", async () => {
    const { buyer, order } = await paidOrder();
    const r = await createReview(db, buyer.profile.id, {
      orderId: order.id,
      targetType: "FARMER",
      rating: 5,
      comment: "Great grain",
    });
    expect(r).toMatchObject({
      rating: 5,
      comment: "Great grain",
      moderationStatus: "VISIBLE",
      targetId: order.farmerProfileId,
    });
    await expect(
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 1 }),
    ).rejects.toMatchObject({ code: "DUPLICATE_REVIEW" });
    const state = await getOrderReviewState(db, buyer.profile.id, order.id);
    expect(state).toMatchObject({ open: true, farmer: { rating: 5 }, carrier: null });
  });

  it("simultaneous double submissions create exactly one review", async () => {
    const { buyer, order } = await paidOrder();
    const results = await Promise.allSettled([
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 4 }),
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 4 }),
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 4 }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await db.select().from(s.reviews).where(eq(s.reviews.orderId, order.id));
    expect(rows).toHaveLength(1);
  });

  it("the carrier can be reviewed only if one was selected, separately from the seller", async () => {
    const none = await paidOrder(false);
    await expect(
      createReview(db, none.buyer.profile.id, {
        orderId: none.order.id,
        targetType: "TRANSPORT_COMPANY",
        rating: 5,
      }),
    ).rejects.toMatchObject({ code: "NO_TRANSPORT" });

    const withC = await paidOrder(true);
    await createReview(db, withC.buyer.profile.id, {
      orderId: withC.order.id,
      targetType: "FARMER",
      rating: 4,
    });
    const cr = await createReview(db, withC.buyer.profile.id, {
      orderId: withC.order.id,
      targetType: "TRANSPORT_COMPANY",
      rating: 3,
    });
    expect(cr.targetId).toBe(withC.carrier!.profile.id);
  });

  it("only the buyer of the order may review it", async () => {
    const { order } = await paidOrder();
    const stranger = await makeBuyer();
    await expect(
      createReview(db, stranger.profile.id, { orderId: order.id, targetType: "FARMER", rating: 5 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rating must be 1 to 5 (database constraint)", async () => {
    const { buyer, order } = await paidOrder();
    await expect(
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 6 }),
    ).rejects.toThrow();
    await expect(
      createReview(db, buyer.profile.id, { orderId: order.id, targetType: "FARMER", rating: 0 }),
    ).rejects.toThrow();
  });

  it("ratings aggregate only VISIBLE reviews and feed carrier bids and seller profile", async () => {
    const { listing } = await setup({ totalQuantity: 300 });
    const carrier = await makeTransport();
    const paidLoad = async () => {
      const buyer = await makeBuyer();
      const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 50, OPTS);
      await finalizeOrderPaid(db, order.id);
      await requestFreightQuotes(db, asBuyer(buyer), order.id, DESTINATION);
      const bid = await placeBid(db, carrier.profile.id, order.id, {
        quotedAmount: 300,
        notes: undefined,
      });
      return { buyer, order, bid };
    };
    const ratings = [5, 4, 1];
    const reviewIds: string[] = [];
    for (const rating of ratings) {
      const { buyer, order, bid } = await paidLoad();
      await selectTransport(db, asBuyer(buyer), order.id, bid.id);
      reviewIds.push(
        (
          await createReview(db, buyer.profile.id, {
            orderId: order.id,
            targetType: "TRANSPORT_COMPANY",
            rating,
          })
        ).id,
      );
    }
    expect(await getRatingSummary(db, "TRANSPORT_COMPANY", carrier.profile.id)).toEqual({
      average: "3.33",
      count: 3,
    });
    // the next buyer sees the carrier's rating beside its quote
    const next = await paidLoad();
    expect(
      (await getFreightStatus(db, next.buyer.profile.id, next.order.id))!.options[0].rating,
    ).toEqual({ average: "3.33", count: 3 });

    // moderation: hiding the 1-star review removes it from the public figures
    await db
      .update(s.reviews)
      .set({ moderationStatus: "HIDDEN" })
      .where(eq(s.reviews.id, reviewIds[2]));
    expect(await getRatingSummary(db, "TRANSPORT_COMPANY", carrier.profile.id)).toEqual({
      average: "4.50",
      count: 2,
    });
    const visible = await getReviewsForTarget(db, "TRANSPORT_COMPANY", carrier.profile.id);
    expect(visible).toHaveLength(2);
    expect(visible[0].buyerName).toBe("Test Buyer"); // never anonymous
  });

  it("no reviews yet means no average", async () => {
    const farmer = await makeFarmer();
    expect(await getRatingSummary(db, "FARMER", farmer.profile.id)).toEqual({
      average: null,
      count: 0,
    });
  });
});

describe("seller contact is released only after payment", () => {
  it("hides phone and address from the buyer until the order is paid", async () => {
    const { listing } = await setup();
    const buyer = await makeBuyer();
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, OPTS);
    const before = await getBuyerOrder(db, buyer.profile.id, order.id);
    expect(before!.sellerContact).toBeNull();
    expect(JSON.stringify(before)).not.toContain("555-0100");

    await finalizeOrderPaid(db, order.id);
    const after = await getBuyerOrder(db, buyer.profile.id, order.id);
    expect(after!.sellerContact).toMatchObject({ name: "Test Farmer", phone: "555-0100" });
    // another buyer can never see it
    const stranger = await makeBuyer();
    expect(await getBuyerOrder(db, stranger.profile.id, order.id)).toBeNull();
  });
});

describe("refunds are the seller's responsibility", () => {
  it("a payment that lands after the reservation expired alerts the seller", async () => {
    const { farmer, listing } = await setup();
    const buyer = await makeBuyer();
    const t0 = new Date("2026-04-01T00:00:00Z");
    const { order } = await directPurchase(db, asBuyer(buyer), listing.id, 10, {
      ...OPTS,
      now: t0,
    });
    await expireReservations(db, {
      now: new Date(t0.getTime() + 31 * 60_000),
      listingId: listing.id,
    });

    const ref = `mock_refund_${Date.now()}`;
    await db.insert(s.paymentAttempts).values({
      orderId: order.id,
      provider: "mock",
      providerReference: ref,
      amount: order.checkoutTotal,
      status: "PENDING",
      idempotencyKey: `idem-${ref}`,
    });
    const outcome = await processPaymentEvent(db, "mock", {
      id: `evt_${ref}`,
      type: "payment.succeeded",
      providerReference: ref,
      amount: order.checkoutTotal,
      currency: "USD",
      raw: {},
    });
    expect(outcome).toBe("REFUND_REQUIRED");
    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, farmer.user.id));
    expect(notes.some((n) => n.type === "REFUND_NEEDED")).toBe(true);
    const mail = (
      await db.select().from(s.emailOutbox).where(eq(s.emailOutbox.toEmail, farmer.user.email))
    ).find((e) => e.template === "REFUND_NEEDED");
    expect(mail).toBeDefined();
  });
});
