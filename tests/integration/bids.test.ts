import { afterAll, describe, expect, it } from "vitest";
import { NO_FEES } from "@/lib/domain/pricing";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  getFreightLoad,
  getMyBidOrderId,
  getMyBids,
  getOpenFreightLoads,
  getTransportBidCounts,
  placeBid,
  updateBid,
  withdrawBid,
} from "@/server/services/bids";
import { directPurchase, finalizeOrderPaid } from "@/server/services/orders";
import {
  countFreightAwaitingChoice,
  getBuyerFreightQuotes,
  requestFreightQuotes,
  selectTransport,
} from "@/server/services/transport-selection";
import type { BidFormInput } from "@/features/bids/schemas";
import {
  DESTINATION,
  db,
  makeBuyer,
  makeFarmer,
  makeListing,
  makePaidOrder,
  makeTransport,
  pool,
} from "./helpers";

afterAll(() => pool.end());

const bid = (over: Partial<BidFormInput> = {}): BidFormInput => ({
  quotedAmount: 850,
  notes: undefined,
  ...over,
});

const liveBids = async (orderId: string) =>
  (
    await db.select().from(s.transportationBids).where(eq(s.transportationBids.orderId, orderId))
  ).filter((b) => b.status === "ACTIVE" || b.status === "SELECTED").length;

describe("placeBid (client rule: carriers bid only after the purchase)", () => {
  it("creates an ACTIVE bid on the paid order, with a company-chosen amount", async () => {
    const { order, listing } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(
      db,
      carrier.id,
      order.id,
      bid({ quotedAmount: 1234.5, notes: "Hopper trailer" }),
    );
    expect(b.status).toBe("ACTIVE");
    expect(b.orderId).toBe(order.id);
    expect(b.listingId).toBe(listing.id);
    expect(b.quotedAmount).toBe("1234.50");
    expect(b.notes).toBe("Hopper trailer");
  });

  it("allows many companies to bid on the same load", async () => {
    const { order } = await makePaidOrder();
    for (let i = 0; i < 3; i++) {
      const { profile } = await makeTransport();
      await placeBid(db, profile.id, order.id, bid({ quotedAmount: 500 + i }));
    }
    expect(await liveBids(order.id)).toBe(3);
  });

  it("rejects a second live bid from the same company (edit instead)", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    await placeBid(db, carrier.id, order.id, bid());
    await expect(placeBid(db, carrier.id, order.id, bid())).rejects.toMatchObject({
      code: "ALREADY_BID",
    });
  });

  it("lets a company bid again after withdrawing", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const first = await placeBid(db, carrier.id, order.id, bid({ quotedAmount: 900 }));
    await withdrawBid(db, carrier.id, first.id);
    const second = await placeBid(db, carrier.id, order.id, bid({ quotedAmount: 700 }));
    expect(second.id).not.toBe(first.id);
    expect((await getFreightLoad(db, carrier.id, order.id))?.myBid?.id).toBe(second.id);
  });

  it("is rejected before payment, before a destination, after selection and on unknown loads", async () => {
    const { profile: carrier } = await makeTransport();

    // unpaid: reserved but not paid
    const farmer = await makeFarmer();
    const buyer = await makeBuyer();
    const listing = await makeListing(farmer.profile.id);
    const { order: unpaid } = await directPurchase(
      db,
      { profileId: buyer.profile.id, userId: buyer.user.id },
      listing.id,
      100,
      { reservationMinutes: 30, fees: NO_FEES },
    );
    await expect(placeBid(db, carrier.id, unpaid.id, bid())).rejects.toMatchObject({
      code: "LOAD_NOT_OPEN",
    });

    // paid, but the buyer has not asked for freight (no destination)
    const { order: noDestination } = await makePaidOrder({ freight: false });
    await expect(placeBid(db, carrier.id, noDestination.id, bid())).rejects.toMatchObject({
      code: "LOAD_NOT_OPEN",
    });

    // a carrier was already chosen
    const { order: awarded, who } = await makePaidOrder();
    const { profile: winner } = await makeTransport();
    const w = await placeBid(db, winner.id, awarded.id, bid());
    await selectTransport(db, who, awarded.id, w.id);
    await expect(placeBid(db, carrier.id, awarded.id, bid())).rejects.toMatchObject({
      code: "LOAD_AWARDED",
    });

    await expect(
      placeBid(db, carrier.id, "00000000-0000-4000-8000-000000000000", bid()),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("two simultaneous submissions from one company create exactly one bid", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const results = await Promise.allSettled([
      placeBid(db, carrier.id, order.id, bid({ quotedAmount: 1 })),
      placeBid(db, carrier.id, order.id, bid({ quotedAmount: 2 })),
      placeBid(db, carrier.id, order.id, bid({ quotedAmount: 3 })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await liveBids(order.id)).toBe(1);
  });
});

describe("updateBid / withdrawBid", () => {
  it("lets the owner edit an unselected bid", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, order.id, bid({ quotedAmount: 900 }));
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
    const { order } = await makePaidOrder();
    const { profile: owner } = await makeTransport();
    const { profile: other } = await makeTransport();
    const b = await placeBid(db, owner.id, order.id, bid());
    await expect(updateBid(db, other.id, b.id, bid({ quotedAmount: 1 }))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(withdrawBid(db, other.id, b.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await getMyBidOrderId(db, other.id, b.id)).toBeNull();
  });

  it("selection locks the chosen bid and closes the others", async () => {
    const { order, who } = await makePaidOrder();
    const { profile: winner } = await makeTransport();
    const { profile: loser } = await makeTransport();
    const w = await placeBid(db, winner.id, order.id, bid({ quotedAmount: 900 }));
    const l = await placeBid(db, loser.id, order.id, bid({ quotedAmount: 950 }));
    await selectTransport(db, who, order.id, w.id);

    await expect(updateBid(db, winner.id, w.id, bid({ quotedAmount: 1 }))).rejects.toMatchObject({
      code: "BID_LOCKED",
    });
    await expect(withdrawBid(db, winner.id, w.id)).rejects.toMatchObject({ code: "BID_LOCKED" });

    const [closed] = await db
      .select()
      .from(s.transportationBids)
      .where(eq(s.transportationBids.id, l.id));
    expect(closed.status).toBe("NOT_SELECTED");
    await expect(updateBid(db, loser.id, l.id, bid({ quotedAmount: 1 }))).rejects.toMatchObject({
      code: "LOAD_AWARDED",
    });
    await expect(withdrawBid(db, loser.id, l.id)).rejects.toMatchObject({ code: "LOAD_AWARDED" });

    // the losing carrier is told, in-app
    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, (await userOf(loser.id))!));
    expect(notes.find((n) => n.type === "BID_NOT_SELECTED")).toMatchObject({
      relatedEntityType: "freight",
      relatedEntityId: order.id,
    });
  });

  it("a withdrawn bid cannot be edited or withdrawn again", async () => {
    const { order } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    const b = await placeBid(db, carrier.id, order.id, bid());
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
});

async function userOf(companyProfileId: string) {
  const [row] = await db
    .select({ userId: s.transportCompanyProfiles.userId })
    .from(s.transportCompanyProfiles)
    .where(eq(s.transportCompanyProfiles.id, companyProfileId));
  return row?.userId;
}

describe("what carriers see", () => {
  it("open loads show the route and quantity, never the buyer or the street address", async () => {
    const { order } = await makePaidOrder({ quantity: 300 });
    const { profile: carrier } = await makeTransport();
    const page = await getOpenFreightLoads(db, carrier.id, { page: 1, pageSize: 50 });
    const row = page.rows.find((r) => r.load.orderId === order.id);
    expect(row?.load).toMatchObject({
      quantity: "300.000",
      pickupLocation: "Des Moines, IA",
      destination: { city: "Omaha", state: "NE", postalCode: "68102" },
      open: true,
    });
    const text = JSON.stringify(row);
    expect(text).not.toMatch(/Elevator Rd|Test Buyer|555-0200|@test\.dev/);
  });

  it("a load leaves the open list once a carrier is chosen; only bidders can still open it", async () => {
    const { order, who } = await makePaidOrder();
    const { profile: bidder } = await makeTransport();
    const { profile: bystander } = await makeTransport();
    const b = await placeBid(db, bidder.id, order.id, bid());
    await selectTransport(db, who, order.id, b.id);

    const open = await getOpenFreightLoads(db, bystander.id, { page: 1, pageSize: 50 });
    expect(open.rows.some((r) => r.load.orderId === order.id)).toBe(false);
    expect(await getFreightLoad(db, bystander.id, order.id)).toBeNull();
    expect((await getFreightLoad(db, bidder.id, order.id))?.load.open).toBe(false);
  });

  it("paid orders without a freight request never reach carriers", async () => {
    const { order } = await makePaidOrder({ freight: false });
    const { profile: carrier } = await makeTransport();
    const open = await getOpenFreightLoads(db, carrier.id, { page: 1, pageSize: 50 });
    expect(open.rows.some((r) => r.load.orderId === order.id)).toBe(false);
    expect(await getFreightLoad(db, carrier.id, order.id)).toBeNull();
  });

  it("a company only sees its own bids, with status counts", async () => {
    const { profile: mine } = await makeTransport();
    const { profile: theirs } = await makeTransport();
    const o1 = (await makePaidOrder()).order;
    const o2 = (await makePaidOrder()).order;
    const b1 = await placeBid(db, mine.id, o1.id, bid());
    await placeBid(db, mine.id, o2.id, bid());
    await placeBid(db, theirs.id, o1.id, bid());
    await withdrawBid(db, mine.id, b1.id);

    const page = await getMyBids(db, mine.id, { page: 1, pageSize: 10 });
    expect(page.total).toBe(2);
    expect(page.rows.every((r) => r.bid.transportCompanyProfileId === mine.id)).toBe(true);
    expect(await getTransportBidCounts(db, mine.id)).toEqual({
      ACTIVE: 1,
      SELECTED: 0,
      WITHDRAWN: 1,
      NOT_SELECTED: 0,
    });

    const active = await getMyBids(db, mine.id, { status: "ACTIVE", page: 1, pageSize: 10 });
    expect(active.rows.map((r) => r.load.orderId)).toEqual([o2.id]);
  });
});

describe("requestFreightQuotes", () => {
  it("only the buyer of a paid order can open it to carriers, and every carrier is told", async () => {
    const { order, who } = await makePaidOrder({ freight: false });
    const { user: carrierUser } = await makeTransport();
    const stranger = await makeBuyer();
    await expect(
      requestFreightQuotes(
        db,
        { profileId: stranger.profile.id, userId: stranger.user.id },
        order.id,
        DESTINATION,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(requestFreightQuotes(db, who, order.id, DESTINATION)).resolves.toEqual({
      firstRequest: true,
    });
    const [o] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o).toMatchObject({ deliveryCity: "Omaha", deliveryPostalCode: "68102" });
    expect(o.freightRequestedAt).not.toBeNull();

    const notes = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, carrierUser.id));
    const posted = notes.find((n) => n.relatedEntityId === order.id);
    expect(posted).toMatchObject({ type: "FREIGHT_LOAD_POSTED", relatedEntityType: "freight" });
    expect(`${posted?.title} ${posted?.body}`).not.toMatch(/Elevator Rd|Test Buyer/);
  });

  it("is refused before payment", async () => {
    const farmer = await makeFarmer();
    const buyer = await makeBuyer();
    const listing = await makeListing(farmer.profile.id);
    const who = { profileId: buyer.profile.id, userId: buyer.user.id };
    const { order } = await directPurchase(db, who, listing.id, 100, {
      reservationMinutes: 30,
      fees: NO_FEES,
    });
    await expect(requestFreightQuotes(db, who, order.id, DESTINATION)).rejects.toMatchObject({
      code: "NOT_PURCHASED",
    });
  });

  it("the destination can be corrected until the first bid, then it is fixed", async () => {
    const { order, who } = await makePaidOrder();
    await expect(
      requestFreightQuotes(db, who, order.id, { ...DESTINATION, city: "Lincoln" }),
    ).resolves.toEqual({ firstRequest: false });

    const { profile: carrier } = await makeTransport();
    await placeBid(db, carrier.id, order.id, bid());
    await expect(
      requestFreightQuotes(db, who, order.id, { ...DESTINATION, city: "Kearney" }),
    ).rejects.toMatchObject({ code: "DESTINATION_LOCKED" });
    const [o] = await db.select().from(s.orders).where(eq(s.orders.id, order.id));
    expect(o.deliveryCity).toBe("Lincoln");
  });

  it("a new quote notifies the buyer (not the farmer)", async () => {
    const { order, buyer, farmer } = await makePaidOrder();
    const { profile: carrier } = await makeTransport();
    await placeBid(db, carrier.id, order.id, bid({ quotedAmount: 640 }));
    const forBuyer = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, buyer.user.id));
    expect(forBuyer.some((n) => n.type === "NEW_BID" && n.relatedEntityId === order.id)).toBe(true);
    const forFarmer = await db
      .select()
      .from(s.notifications)
      .where(eq(s.notifications.userId, farmer.user.id));
    expect(forFarmer.some((n) => n.type === "NEW_BID")).toBe(false);
  });
});

describe("buyer's freight quotes page", () => {
  it("lists every requested load with all its quotes, cheapest first, scoped to the buyer", async () => {
    const a = await makePaidOrder();
    const who = a.who;
    // a second paid load for the same buyer, on another listing
    const listing2 = await makeListing(a.farmer.profile.id);
    const { order: second } = await directPurchase(db, who, listing2.id, 100, {
      reservationMinutes: 30,
      fees: NO_FEES,
    });
    await finalizeOrderPaid(db, second.id);
    await requestFreightQuotes(db, who, second.id, DESTINATION);
    // and a paid order without a freight request
    const listing3 = await makeListing(a.farmer.profile.id);
    const { order: third } = await directPurchase(db, who, listing3.id, 100, {
      reservationMinutes: 30,
      fees: NO_FEES,
    });
    await finalizeOrderPaid(db, third.id);

    const [c1, c2, c3] = [await makeTransport(), await makeTransport(), await makeTransport()];
    await placeBid(db, c1.profile.id, a.order.id, bid({ quotedAmount: 900, notes: "Hopper" }));
    const cheap = await placeBid(db, c2.profile.id, a.order.id, bid({ quotedAmount: 700 }));
    const gone = await placeBid(db, c3.profile.id, a.order.id, bid({ quotedAmount: 100 }));
    await withdrawBid(db, c3.profile.id, gone.id);

    const page = await getBuyerFreightQuotes(db, a.buyer.profile.id, {
      view: "all",
      page: 1,
      pageSize: 10,
    });
    expect(page.counts).toEqual({ all: 2, open: 2, chosen: 0 });
    expect(page.notRequested).toBe(1);
    const first = page.rows.find((r) => r.orderId === a.order.id)!;
    expect(first.destination).toEqual({ city: "Omaha", state: "NE", postalCode: "68102" });
    expect(first.quotes.map((q) => q.quotedAmount)).toEqual(["700.00", "900.00"]); // withdrawn hidden
    expect(first.quotes[1]).toMatchObject({ notes: "Hopper", status: "ACTIVE" });
    expect(page.rows.find((r) => r.orderId === second.id)!.quotes).toEqual([]);
    expect(JSON.stringify(page)).not.toMatch(/555-0300|Carl|@test\.dev/); // no carrier contact
    expect(await countFreightAwaitingChoice(db, a.buyer.profile.id)).toBe(1);

    // another buyer sees none of it
    const stranger = await makeBuyer();
    const theirs = await getBuyerFreightQuotes(db, stranger.profile.id, {
      view: "all",
      page: 1,
      pageSize: 10,
    });
    expect(theirs.rows).toEqual([]);

    // after choosing, the load moves to "chosen" and shows who won
    await selectTransport(db, who, a.order.id, cheap.id);
    const open = await getBuyerFreightQuotes(db, a.buyer.profile.id, {
      view: "open",
      page: 1,
      pageSize: 10,
    });
    expect(open.rows.map((r) => r.orderId)).toEqual([second.id]);
    const chosen = await getBuyerFreightQuotes(db, a.buyer.profile.id, {
      view: "chosen",
      page: 1,
      pageSize: 10,
    });
    expect(chosen.counts).toEqual({ all: 2, open: 1, chosen: 1 });
    expect(chosen.rows[0].selectedBidId).toBe(cheap.id);
    expect(chosen.rows[0].quotes.map((q) => q.status)).toEqual(["SELECTED", "NOT_SELECTED"]);
    expect(await countFreightAwaitingChoice(db, a.buyer.profile.id)).toBe(0);
  });
});
