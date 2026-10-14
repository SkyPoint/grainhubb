import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  cancelListing,
  createListing,
  getFarmerListing,
  getFarmerListingCounts,
  getFarmerListings,
  getMarketplaceListing,
  getOpenCommodities,
  searchMarketplace,
  updateListing,
} from "@/server/services/listings";
import { marketplaceQuerySchema, type ListingFormInput } from "@/features/listings/schemas";
import { db, makeBuyer, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

let n = 0;
const input = (over: Partial<ListingFormInput> = {}): ListingFormInput => ({
  commodityType: `Corn-${++n}`,
  gradeQuality: "No. 2 Yellow",
  totalQuantity: 1000,
  askingPricePerBushel: 5,
  location: "Des Moines, IA",
  pickupAvailability: "Weekdays",
  ...over,
});
const query = (raw: Record<string, unknown> = {}) => marketplaceQuerySchema.parse(raw);

describe("createListing", () => {
  it("goes live immediately by default with all stock available", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    expect(l.status).toBe("ACTIVE");
    expect(l.totalQuantity).toBe("1000.000");
    expect(l.availableQuantity).toBe("1000.000");
    expect(l.reservedQuantity).toBe("0.000");
    expect(l.soldQuantity).toBe("0.000");
    expect(l.askingPricePerBushel).toBe("5.0000");
  });

  it("starts PENDING (hidden) when approval is required", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input({ commodityType: "PendingCorn" }), {
      requireApproval: true,
    });
    expect(l.status).toBe("PENDING");
    const found = await searchMarketplace(db, query({ q: "PendingCorn" }));
    expect(found.total).toBe(0);
    expect(await getMarketplaceListing(db, l.id)).toBeNull();
  });
});

describe("updateListing", () => {
  it("lets the owner change everything while there is no activity", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    const u = await updateListing(
      db,
      profile.id,
      l.id,
      input({ commodityType: "Soybeans", totalQuantity: 2500, askingPricePerBushel: 11.25 }),
    );
    expect(u.commodityType).toBe("Soybeans");
    expect(u.totalQuantity).toBe("2500.000");
    expect(u.availableQuantity).toBe("2500.000");
    expect(u.askingPricePerBushel).toBe("11.2500");
  });

  it("prevents another farmer from editing (looks like not found)", async () => {
    const { profile: owner } = await makeFarmer();
    const { profile: other } = await makeFarmer();
    const l = await createListing(db, owner.id, input(), { requireApproval: false });
    await expect(updateListing(db, other.id, l.id, input())).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await getFarmerListing(db, other.id, l.id)).toBeNull();
  });

  it("locks commodity, grade and quantity once bushels are reserved, but allows price", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    await db
      .update(s.listings)
      .set({ availableQuantity: "900.000", reservedQuantity: "100.000" })
      .where(eq(s.listings.id, l.id));

    await expect(
      updateListing(db, profile.id, l.id, input({ commodityType: "Other", totalQuantity: 2000 })),
    ).rejects.toMatchObject({
      code: "LISTING_LOCKED",
      fieldErrors: { commodityType: expect.any(String), totalQuantity: expect.any(String) },
    });

    const ok = await updateListing(
      db,
      profile.id,
      l.id,
      input({
        commodityType: l.commodityType,
        gradeQuality: l.gradeQuality,
        totalQuantity: 1000,
        askingPricePerBushel: 6.5,
      }),
    );
    expect(ok.askingPricePerBushel).toBe("6.5000");
    expect(ok.availableQuantity).toBe("900.000");
    expect(ok.reservedQuantity).toBe("100.000");
  });

  it("refuses to edit a cancelled listing", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    await cancelListing(db, profile.id, l.id);
    await expect(updateListing(db, profile.id, l.id, input())).rejects.toMatchObject({
      code: "NOT_EDITABLE",
    });
  });
});

describe("cancelListing", () => {
  it("cancels, closes pending offers and withdraws live bids", async () => {
    const { profile: farmer } = await makeFarmer();
    const { profile: buyer } = await makeBuyer();
    const { profile: carrier } = await makeTransport();
    const l = await createListing(db, farmer.id, input(), { requireApproval: false });

    const [offer] = await db
      .insert(s.offers)
      .values({
        listingId: l.id,
        buyerProfileId: buyer.id,
        proposedPricePerBushel: "4.5",
        requestedQuantity: "100",
      })
      .returning();
    const [bid] = await db
      .insert(s.transportationBids)
      .values({ listingId: l.id, transportCompanyProfileId: carrier.id, quotedAmount: "700" })
      .returning();

    const cancelled = await cancelListing(db, farmer.id, l.id);
    expect(cancelled.kind).toBe("FULL");
    expect(cancelled.listing.status).toBe("CANCELLED");

    const [o] = await db.select().from(s.offers).where(eq(s.offers.id, offer.id));
    const [b] = await db
      .select()
      .from(s.transportationBids)
      .where(eq(s.transportationBids.id, bid.id));
    expect(o.status).toBe("CANCELLED");
    expect(b.status).toBe("WITHDRAWN");
    expect(b.withdrawnAt).not.toBeNull();
  });

  it("with purchases, only the UNPURCHASED portion is cancelled (kind REMAINDER)", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    await db
      .update(s.listings)
      .set({ availableQuantity: "900.000", soldQuantity: "100.000", status: "PARTIALLY_SOLD" })
      .where(eq(s.listings.id, l.id));
    const res = await cancelListing(db, profile.id, l.id);
    expect(res.kind).toBe("REMAINDER");
    expect(res.listing).toMatchObject({
      totalQuantity: "100.000",
      availableQuantity: "0.000",
      soldQuantity: "100.000",
      salesClosed: true,
      status: "SOLD",
    });
  });

  it("only the owner can cancel", async () => {
    const { profile: owner } = await makeFarmer();
    const { profile: other } = await makeFarmer();
    const l = await createListing(db, owner.id, input(), { requireApproval: false });
    await expect(cancelListing(db, other.id, l.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("farmer listing queries", () => {
  it("paginates, filters by status and counts per status for the owner only", async () => {
    const { profile } = await makeFarmer();
    const { profile: stranger } = await makeFarmer();
    await createListing(db, stranger.id, input(), { requireApproval: false });

    const made = [];
    for (let i = 0; i < 7; i++) {
      made.push(await createListing(db, profile.id, input(), { requireApproval: false }));
    }
    await cancelListing(db, profile.id, made[0].id);

    const counts = await getFarmerListingCounts(db, profile.id);
    expect(counts).toMatchObject({ ACTIVE: 6, CANCELLED: 1, SOLD: 0 });

    const page1 = await getFarmerListings(db, profile.id, { page: 1, pageSize: 5 });
    const page2 = await getFarmerListings(db, profile.id, { page: 2, pageSize: 5 });
    expect(page1.total).toBe(7);
    expect(page1.rows).toHaveLength(5);
    expect(page2.rows).toHaveLength(2);
    expect(new Set([...page1.rows, ...page2.rows].map((r) => r.id)).size).toBe(7);

    const cancelledOnly = await getFarmerListings(db, profile.id, {
      status: "CANCELLED",
      page: 1,
      pageSize: 10,
    });
    expect(cancelledOnly.rows.map((r) => r.id)).toEqual([made[0].id]);
  });
});

describe("marketplace search", () => {
  async function seedMarket() {
    const tag = `Mkt${Date.now()}x${++n}`;
    const { profile } = await makeFarmer();
    const mk = (over: Partial<ListingFormInput>) =>
      createListing(db, profile.id, input({ ...over }), { requireApproval: false });

    const corn = await mk({
      commodityType: `${tag}Corn`,
      askingPricePerBushel: 4,
      totalQuantity: 5000,
      location: "Ames, IA",
    });
    const beans = await mk({
      commodityType: `${tag}Beans`,
      askingPricePerBushel: 11,
      totalQuantity: 800,
      location: "Omaha, NE",
      gradeQuality: "No. 1",
    });
    const wheat = await mk({
      commodityType: `${tag}Wheat`,
      askingPricePerBushel: 6,
      totalQuantity: 2000,
      location: "Wichita, KS",
    });
    const cancelled = await mk({ commodityType: `${tag}Cancelled`, askingPricePerBushel: 50 });
    await cancelListing(db, profile.id, cancelled.id);
    const soldOut = await mk({
      commodityType: `${tag}SoldOut`,
      askingPricePerBushel: 50,
      totalQuantity: 100,
    });
    await db
      .update(s.listings)
      .set({ availableQuantity: "0", soldQuantity: "100", status: "SOLD" })
      .where(eq(s.listings.id, soldOut.id));
    const fullyReserved = await mk({
      commodityType: `${tag}Reserved`,
      askingPricePerBushel: 50,
      totalQuantity: 100,
    });
    await db
      .update(s.listings)
      .set({ availableQuantity: "0", reservedQuantity: "100" })
      .where(eq(s.listings.id, fullyReserved.id));
    const partial = await mk({
      commodityType: `${tag}Partial`,
      askingPricePerBushel: 50,
      totalQuantity: 100,
    });
    await db
      .update(s.listings)
      .set({ availableQuantity: "40", soldQuantity: "60", status: "PARTIALLY_SOLD" })
      .where(eq(s.listings.id, partial.id));
    return { tag, corn, beans, wheat, cancelled, soldOut, fullyReserved, partial };
  }

  it("shows only purchasable inventory (active/partially sold with stock)", async () => {
    const { tag, ...ids } = await seedMarket();
    const res = await searchMarketplace(db, query({ q: tag, pageSize: 48 }));
    const found = new Set(res.rows.map((r) => r.id));
    expect(found.has(ids.corn.id)).toBe(true);
    expect(found.has(ids.beans.id)).toBe(true);
    expect(found.has(ids.partial.id)).toBe(true);
    expect(found.has(ids.cancelled.id)).toBe(false);
    expect(found.has(ids.soldOut.id)).toBe(false);
    expect(found.has(ids.fullyReserved.id)).toBe(false);
  });

  it("filters by price range, minimum quantity, location, grade and commodity", async () => {
    const { tag } = await seedMarket();
    const names = async (raw: Record<string, unknown>) =>
      (await searchMarketplace(db, query({ q: tag, pageSize: 48, ...raw }))).rows
        .map((r) => r.commodityType.replace(tag, ""))
        .sort();

    expect(await names({ minPrice: 5, maxPrice: 7 })).toEqual(["Wheat"]);
    expect(await names({ minQuantity: 1000 })).toEqual(["Corn", "Wheat"]);
    expect(await names({ location: "omaha" })).toEqual(["Beans"]);
    expect(await names({ grade: "No. 1" })).toEqual(["Beans"]);
    expect(await names({ commodity: `${tag}corn` })).toEqual(["Corn"]);
  });

  it("sorts by price and quantity", async () => {
    const { tag } = await seedMarket();
    const asc = await searchMarketplace(db, query({ q: tag, sort: "price_asc", pageSize: 48 }));
    const prices = asc.rows.map((r) => Number(r.askingPricePerBushel));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));

    const qty = await searchMarketplace(db, query({ q: tag, sort: "quantity_desc", pageSize: 48 }));
    const avail = qty.rows.map((r) => Number(r.availableQuantity));
    expect(avail).toEqual([...avail].sort((a, b) => b - a));
  });

  it("paginates with a stable total", async () => {
    const tag = `Page${Date.now()}x${++n}`;
    const { profile } = await makeFarmer();
    for (let i = 0; i < 8; i++) {
      await createListing(db, profile.id, input({ commodityType: `${tag}-${i}` }), {
        requireApproval: false,
      });
    }
    const a = await searchMarketplace(db, query({ q: tag, pageSize: 6, page: 1 }));
    const b = await searchMarketplace(db, query({ q: tag, pageSize: 6, page: 2 }));
    expect(a.total).toBe(8);
    expect(b.total).toBe(8);
    expect(a.rows).toHaveLength(6);
    expect(b.rows).toHaveLength(2);
    expect(a.rows.some((r) => b.rows.some((x) => x.id === r.id))).toBe(false);
  });

  it("treats LIKE wildcards in the search text literally", async () => {
    const { profile } = await makeFarmer();
    const pct = await createListing(db, profile.id, input({ notes: "100% moisture tested" }), {
      requireApproval: false,
    });
    const res = await searchMarketplace(db, query({ q: "%", pageSize: 48 }));
    expect(res.rows.map((r) => r.id)).toContain(pct.id);
    expect(res.rows.every((r) => JSON.stringify(r).includes("%"))).toBe(true);
  });

  it("exposes the farmer's public profile but never the account email", async () => {
    const ids = await seedMarket();
    const detail = await getMarketplaceListing(db, ids.corn.id);
    expect(detail).not.toBeNull();
    // Public sellers show name, farm and city/state only. Phone and street address are released to
    // the buyer after payment (client decision), and the account email is never exposed.
    expect(Object.keys(detail!.seller).sort()).toEqual([
      "city",
      "farmName",
      "fullName",
      "name",
      "state",
    ]);
    expect(JSON.stringify(detail)).not.toMatch(
      /555-0100|phone|addressLine|@test\.dev|email|password/i,
    );
  });

  it("returns null detail for cancelled, sold-out and unknown listings", async () => {
    const ids = await seedMarket();
    expect(await getMarketplaceListing(db, ids.cancelled.id)).toBeNull();
    expect(await getMarketplaceListing(db, ids.soldOut.id)).toBeNull();
    expect(await getMarketplaceListing(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("lists distinct open commodities for the filter dropdown", async () => {
    const { tag } = await seedMarket();
    const list = await getOpenCommodities(db);
    expect(list).toContain(`${tag}Corn`);
    expect(list).not.toContain(`${tag}Cancelled`);
    expect(new Set(list).size).toBe(list.length);
  });
});
