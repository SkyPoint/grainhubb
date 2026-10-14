import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  countLiveBids,
  getLiveBid,
  getMyBid,
  getMyBids,
  getPublicBidsForListing,
  getTransportBidCounts,
  placeBid,
  updateBid,
  withdrawBid,
} from "@/server/services/bids";
import { cancelListing, createListing } from "@/server/services/listings";
import type { BidFormInput } from "@/features/bids/schemas";
import { db, makeFarmer, makeTransport, pool } from "./helpers";

afterAll(() => pool.end());

const bid = (over: Partial<BidFormInput> = {}): BidFormInput => ({
  quotedAmount: 850,
  notes: undefined,
  ...over,
});

async function openListing(total = 1000) {
  const { profile } = await makeFarmer();
  const listing = await createListing(
    db,
    profile.id,
    {
      commodityType: "Corn",
      gradeQuality: "No. 2",
      totalQuantity: total,
      askingPricePerBushel: 5,
      location: "Ames, IA",
      pickupAvailability: "Weekdays",
    },
    { requireApproval: false },
  );
  return { farmer: profile, listing };
}

describe("placeBid", () => {
  it("creates an ACTIVE bid with a company-chosen amount (no formula)", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(
      db,
      carrier.id,
      listing.id,
      bid({ quotedAmount: 1234.5, notes: "Hopper trailer" }),
    );
    expect(b.status).toBe("ACTIVE");
    expect(b.quotedAmount).toBe("1234.50");
    expect(b.notes).toBe("Hopper trailer");
  });

  it("allows many companies to bid on the same listing", async () => {
    const { listing } = await openListing();
    for (let i = 0; i < 3; i++) {
      const { profile } = await makeTransport();
      await placeBid(db, profile.id, listing.id, bid({ quotedAmount: 500 + i }));
    }
    expect(await countLiveBids(db, listing.id)).toBe(3);
  });

  it("rejects a second live bid from the same company (edit instead)", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    await placeBid(db, carrier.id, listing.id, bid());
    await expect(placeBid(db, carrier.id, listing.id, bid())).rejects.toMatchObject({
      code: "ALREADY_BID",
    });
  });

  it("lets a company bid again after withdrawing", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const first = await placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 900 }));
    await withdrawBid(db, carrier.id, first.id);
    const second = await placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 700 }));
    expect(second.id).not.toBe(first.id);
    expect((await getLiveBid(db, carrier.id, listing.id))?.id).toBe(second.id);
  });

  it("is rejected on cancelled, sold-out, pending and unknown listings", async () => {
    const { profile: carrier } = await makeTransport();

    const { farmer, listing: cancelled } = await openListing();
    await cancelListing(db, farmer.id, cancelled.id);
    await expect(placeBid(db, carrier.id, cancelled.id, bid())).rejects.toMatchObject({
      code: "LISTING_NOT_OPEN",
    });

    const { listing: sold } = await openListing(100);
    await db
      .update(s.listings)
      .set({ availableQuantity: "0", soldQuantity: "100", status: "SOLD" })
      .where(eq(s.listings.id, sold.id));
    await expect(placeBid(db, carrier.id, sold.id, bid())).rejects.toMatchObject({
      code: "LISTING_NOT_OPEN",
    });

    const { listing: reserved } = await openListing(100);
    await db
      .update(s.listings)
      .set({ availableQuantity: "0", reservedQuantity: "100" })
      .where(eq(s.listings.id, reserved.id));
    await expect(placeBid(db, carrier.id, reserved.id, bid())).rejects.toMatchObject({
      code: "LISTING_NOT_OPEN",
    });

    await expect(
      placeBid(db, carrier.id, "00000000-0000-4000-8000-000000000000", bid()),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("two simultaneous submissions from one company create exactly one bid", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const results = await Promise.allSettled([
      placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 1 })),
      placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 2 })),
      placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 3 })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await countLiveBids(db, listing.id)).toBe(1);
  });
});

describe("updateBid / withdrawBid", () => {
  it("lets the owner edit an unselected bid", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, listing.id, bid({ quotedAmount: 900 }));
    const u = await updateBid(
      db,
      carrier.id,
      b.id,
      bid({ quotedAmount: 750.25, notes: "Updated" }),
    );
    expect(u.quotedAmount).toBe("750.25");
    expect(u.notes).toBe("Updated");
  });

  it("another company cannot edit or withdraw it (looks like not found)", async () => {
    const { listing } = await openListing();
    const { profile: owner } = await makeTransport();
    const { profile: other } = await makeTransport();
    const b = await placeBid(db, owner.id, listing.id, bid());
    await expect(updateBid(db, other.id, b.id, bid({ quotedAmount: 1 }))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(withdrawBid(db, other.id, b.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await getMyBid(db, other.id, b.id)).toBeNull();
  });

  it("a SELECTED bid is locked against edit and withdraw", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, listing.id, bid());
    await db
      .update(s.transportationBids)
      .set({ status: "SELECTED" })
      .where(eq(s.transportationBids.id, b.id));
    await expect(updateBid(db, carrier.id, b.id, bid({ quotedAmount: 1 }))).rejects.toMatchObject({
      code: "BID_LOCKED",
    });
    await expect(withdrawBid(db, carrier.id, b.id)).rejects.toMatchObject({ code: "BID_LOCKED" });
  });

  it("a withdrawn bid cannot be edited or withdrawn again", async () => {
    const { listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, listing.id, bid());
    const w = await withdrawBid(db, carrier.id, b.id);
    expect(w.status).toBe("WITHDRAWN");
    expect(w.withdrawnAt).not.toBeNull();
    await expect(updateBid(db, carrier.id, b.id, bid())).rejects.toMatchObject({
      code: "BID_WITHDRAWN",
    });
    await expect(withdrawBid(db, carrier.id, b.id)).rejects.toMatchObject({
      code: "BID_WITHDRAWN",
    });
  });

  it("editing is blocked once the listing is no longer open, but withdrawing is still allowed", async () => {
    const { listing } = await openListing(100);
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, listing.id, bid());
    await db
      .update(s.listings)
      .set({ availableQuantity: "0", soldQuantity: "100", status: "SOLD" })
      .where(eq(s.listings.id, listing.id));
    await expect(updateBid(db, carrier.id, b.id, bid({ quotedAmount: 5 }))).rejects.toMatchObject({
      code: "LISTING_NOT_OPEN",
    });
    await expect(withdrawBid(db, carrier.id, b.id)).resolves.toMatchObject({ status: "WITHDRAWN" });
  });
});

describe("bid visibility", () => {
  it("public bid list shows company name and quote but never contact details", async () => {
    const { listing } = await openListing();
    const { profile: a } = await makeTransport();
    const { profile: b } = await makeTransport();
    const bidA = await placeBid(db, a.id, listing.id, bid({ quotedAmount: 900 }));
    await placeBid(db, b.id, listing.id, bid({ quotedAmount: 700 }));
    await withdrawBid(db, a.id, bidA.id);

    const list = await getPublicBidsForListing(db, listing.id);
    expect(list).toHaveLength(1);
    expect(list[0].companyName).toBe("Test Haulers");
    expect(list[0].quotedAmount).toBe("700.00");
    expect(JSON.stringify(list)).not.toMatch(/555-0300|phone|email|contact/i);
  });

  it("orders public bids cheapest first", async () => {
    const { listing } = await openListing();
    for (const amt of [900, 300, 600]) {
      const { profile } = await makeTransport();
      await placeBid(db, profile.id, listing.id, bid({ quotedAmount: amt }));
    }
    const amounts = (await getPublicBidsForListing(db, listing.id)).map((x) =>
      Number(x.quotedAmount),
    );
    expect(amounts).toEqual([300, 600, 900]);
  });

  it("a company only sees its own bids, with status counts", async () => {
    const { profile: mine } = await makeTransport();
    const { profile: theirs } = await makeTransport();
    const l1 = (await openListing()).listing;
    const l2 = (await openListing()).listing;
    const b1 = await placeBid(db, mine.id, l1.id, bid());
    await placeBid(db, mine.id, l2.id, bid());
    await placeBid(db, theirs.id, l1.id, bid());
    await withdrawBid(db, mine.id, b1.id);

    const page = await getMyBids(db, mine.id, { page: 1, pageSize: 10 });
    expect(page.total).toBe(2);
    expect(page.rows.every((r) => r.bid.transportCompanyProfileId === mine.id)).toBe(true);
    expect(await getTransportBidCounts(db, mine.id)).toEqual({
      ACTIVE: 1,
      SELECTED: 0,
      WITHDRAWN: 1,
    });

    const active = await getMyBids(db, mine.id, { status: "ACTIVE", page: 1, pageSize: 10 });
    expect(active.rows.map((r) => r.listing.id)).toEqual([l2.id]);
  });
});

describe("cancelling a listing withdraws its bids", () => {
  it("removes them from the public list and frees the company to bid elsewhere", async () => {
    const { farmer, listing } = await openListing();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, listing.id, bid());
    await cancelListing(db, farmer.id, listing.id);
    expect(await getPublicBidsForListing(db, listing.id)).toHaveLength(0);
    expect((await getMyBid(db, carrier.id, b.id))?.bid.status).toBe("WITHDRAWN");
  });
});
