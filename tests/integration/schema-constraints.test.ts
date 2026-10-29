import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  db,
  makeBuyer,
  makeFarmer,
  makeListing,
  makePaidOrder,
  makeTransport,
  pool,
} from "./helpers";

afterAll(() => pool.end());

/** Postgres error code lives on err.cause for drizzle-wrapped errors. */
async function pgCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    return err.cause?.code ?? err.code;
  }
}
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";

describe("inventory constraints", () => {
  it("rejects a listing whose quantities do not balance", async () => {
    const { profile } = await makeFarmer();
    const code = await pgCode(
      db.insert(s.listings).values({
        farmerProfileId: profile.id,
        commodityType: "Corn",
        gradeQuality: "A",
        totalQuantity: "100",
        availableQuantity: "50",
        askingPricePerBushel: "5",
        location: "X",
        pickupAvailability: "Y",
      }),
    );
    expect(code).toBe(CHECK_VIOLATION);
  });

  it("rejects negative available quantity", async () => {
    const { profile } = await makeFarmer();
    const listing = await makeListing(profile.id, "100.000");
    const code = await pgCode(
      db
        .update(s.listings)
        .set({ availableQuantity: "-1", reservedQuantity: "101" })
        .where(eq(s.listings.id, listing.id)),
    );
    expect(code).toBe(CHECK_VIOLATION);
  });

  it("accepts a balanced reserve in one statement", async () => {
    const { profile } = await makeFarmer();
    const listing = await makeListing(profile.id, "100.000");
    await db
      .update(s.listings)
      .set({ availableQuantity: "60.000", reservedQuantity: "40.000" })
      .where(eq(s.listings.id, listing.id));
    const [row] = await db.select().from(s.listings).where(eq(s.listings.id, listing.id));
    expect(row.reservedQuantity).toBe("40.000");
  });
});

describe("order money constraints", () => {
  it("rejects a checkout total that includes anything beyond commodity + platform fee", async () => {
    const { profile: farmer } = await makeFarmer();
    const { profile: buyer } = await makeBuyer();
    const listing = await makeListing(farmer.id);
    const code = await pgCode(
      db.insert(s.orders).values({
        listingId: listing.id,
        farmerProfileId: farmer.id,
        buyerProfileId: buyer.id,
        purchasedQuantity: "100",
        agreedPricePerBushel: "5",
        commodityTotal: "500.00",
        platformFeeAmount: "0.00",
        checkoutTotal: "650.00", // would smuggle a 150.00 freight charge into checkout
      }),
    );
    expect(code).toBe(CHECK_VIOLATION);
  });

  it("allows an order with no selected transportation and assigns an order number", async () => {
    const { profile: farmer } = await makeFarmer();
    const { profile: buyer } = await makeBuyer();
    const listing = await makeListing(farmer.id);
    const [order] = await db
      .insert(s.orders)
      .values({
        listingId: listing.id,
        farmerProfileId: farmer.id,
        buyerProfileId: buyer.id,
        purchasedQuantity: "100",
        agreedPricePerBushel: "5",
        commodityTotal: "500.00",
        checkoutTotal: "500.00",
      })
      .returning();
    expect(order.selectedTransportationBidId).toBeNull();
    expect(order.orderNumber).toBeGreaterThanOrEqual(1000);
  });
});

describe("transport bids", () => {
  it("allows one live bid per company per load, but a new one after withdrawal", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const bid = {
      listingId: order.listingId,
      orderId: order.id,
      transportCompanyProfileId: carrier.id,
      quotedAmount: "800.00",
    };

    const [first] = await db.insert(s.transportationBids).values(bid).returning();
    expect(await pgCode(db.insert(s.transportationBids).values(bid))).toBe(UNIQUE_VIOLATION);

    await db
      .update(s.transportationBids)
      .set({ status: "WITHDRAWN" })
      .where(eq(s.transportationBids.id, first.id));
    await expect(db.insert(s.transportationBids).values(bid)).resolves.toBeDefined();
  });

  it("rejects negative quotes", async () => {
    const { profile: farmer } = await makeFarmer();
    const { profile: carrier } = await makeTransport();
    const listing = await makeListing(farmer.id);
    const code = await pgCode(
      db.insert(s.transportationBids).values({
        listingId: listing.id,
        transportCompanyProfileId: carrier.id,
        quotedAmount: "-1",
      }),
    );
    expect(code).toBe(CHECK_VIOLATION);
  });
});

describe("reviews", () => {
  async function completedOrder() {
    const { profile: farmer } = await makeFarmer();
    const { profile: buyer } = await makeBuyer();
    const listing = await makeListing(farmer.id);
    const [order] = await db
      .insert(s.orders)
      .values({
        listingId: listing.id,
        farmerProfileId: farmer.id,
        buyerProfileId: buyer.id,
        purchasedQuantity: "10",
        agreedPricePerBushel: "5",
        commodityTotal: "50.00",
        checkoutTotal: "50.00",
        orderStatus: "COMPLETED",
      })
      .returning();
    return { farmer, buyer, order };
  }

  it("enforces rating range and one review per party per order", async () => {
    const { farmer, buyer, order } = await completedOrder();
    const review = {
      orderId: order.id,
      buyerProfileId: buyer.id,
      targetType: "FARMER" as const,
      targetId: farmer.id,
    };

    expect(await pgCode(db.insert(s.reviews).values({ ...review, rating: 6 }))).toBe(
      CHECK_VIOLATION,
    );
    expect(await pgCode(db.insert(s.reviews).values({ ...review, rating: 0 }))).toBe(
      CHECK_VIOLATION,
    );
    await db.insert(s.reviews).values({ ...review, rating: 5 });
    expect(await pgCode(db.insert(s.reviews).values({ ...review, rating: 4 }))).toBe(
      UNIQUE_VIOLATION,
    );
  });
});

describe("payments and webhooks", () => {
  it("makes provider events and references idempotent", async () => {
    const event = {
      provider: "mock",
      providerEventId: `evt_${Date.now()}`,
      type: "payment.succeeded",
      payload: {},
    };
    await db.insert(s.paymentWebhookEvents).values(event);
    expect(await pgCode(db.insert(s.paymentWebhookEvents).values(event))).toBe(UNIQUE_VIOLATION);
  });

  it("rejects a zero-amount payment attempt", async () => {
    const { profile: farmer } = await makeFarmer();
    const { profile: buyer } = await makeBuyer();
    const listing = await makeListing(farmer.id);
    const [order] = await db
      .insert(s.orders)
      .values({
        listingId: listing.id,
        farmerProfileId: farmer.id,
        buyerProfileId: buyer.id,
        purchasedQuantity: "10",
        agreedPricePerBushel: "5",
        commodityTotal: "50.00",
        checkoutTotal: "50.00",
      })
      .returning();
    const code = await pgCode(
      db.insert(s.paymentAttempts).values({
        orderId: order.id,
        provider: "mock",
        amount: "0",
        idempotencyKey: `k-${Date.now()}`,
      }),
    );
    expect(code).toBe(CHECK_VIOLATION);
  });
});

describe("users", () => {
  it("treats emails case-insensitively unique", async () => {
    const email = `Dup-${Date.now()}@Test.dev`;
    await db.insert(s.users).values({ email, passwordHash: "x", role: "BUYER" });
    const code = await pgCode(
      db.insert(s.users).values({ email: email.toLowerCase(), passwordHash: "x", role: "BUYER" }),
    );
    expect(code).toBe(UNIQUE_VIOLATION);
  });

  it("enforces one profile per user", async () => {
    const { user } = await makeBuyer();
    const code = await pgCode(
      db.insert(s.buyerProfiles).values({ userId: user.id, fullName: "Again", phone: "1" }),
    );
    expect(code).toBe(UNIQUE_VIOLATION);
  });
});

describe("concurrent updates keep the invariant", () => {
  it("balanced check blocks an unbalanced concurrent write", async () => {
    const { profile } = await makeFarmer();
    const listing = await makeListing(profile.id, "10.000");
    // 20 workers each try to reserve 1 bushel with a guarded atomic UPDATE.
    const attempts = Array.from({ length: 20 }, () =>
      db.execute(sql`
        update listings
        set available_quantity = available_quantity - 1, reserved_quantity = reserved_quantity + 1
        where id = ${listing.id} and available_quantity >= 1`),
    );
    await Promise.all(attempts);
    const [row] = await db.select().from(s.listings).where(eq(s.listings.id, listing.id));
    expect(row.availableQuantity).toBe("0.000");
    expect(row.reservedQuantity).toBe("10.000");
  });
});
