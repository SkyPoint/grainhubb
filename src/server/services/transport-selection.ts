import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { transportSelected } from "./events";
import type { Page } from "./listings";
import { getRatingSummaries, type RatingSummary } from "./reviews";

type Db = NodePgDatabase<Record<string, unknown>>;

/** Orders that count as a finalized purchase (the platform's success state). */
const PURCHASED = ["PAID", "COMPLETED"] as const;

// ------------------------------------------------------------------ buyer: choose a carrier AFTER purchase

export interface CarrierOption {
  bidId: string;
  companyName: string;
  quotedAmount: string;
  notes: string | null;
  rating: RatingSummary;
}

/**
 * Client rules: a buyer reviews transportation bids AFTER the purchase and may choose one. It is
 * optional (buyers with their own carrier simply skip it) and FINAL: the choice cannot be changed
 * or cancelled, and the carrier cannot decline. Every bid covers the whole load; if the buyer took
 * only part of it, buyer and carrier agree the adjusted cost directly.
 */
export async function getCarrierOptions(
  db: Db,
  buyerProfileId: string,
  orderId: string,
): Promise<{ options: CarrierOption[]; selectedBidId: string | null; canSelect: boolean } | null> {
  const [order] = await db
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyerProfileId)));
  if (!order) return null;

  const rows = await db
    .select({
      bidId: s.transportationBids.id,
      companyId: s.transportCompanyProfiles.id,
      companyName: s.transportCompanyProfiles.companyName,
      quotedAmount: s.transportationBids.quotedAmount,
      notes: s.transportationBids.notes,
    })
    .from(s.transportationBids)
    .innerJoin(
      s.transportCompanyProfiles,
      eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
    )
    .where(
      and(
        eq(s.transportationBids.listingId, order.listingId),
        inArray(s.transportationBids.status, ["ACTIVE", "SELECTED"]),
      ),
    )
    .orderBy(asc(s.transportationBids.quotedAmount), asc(s.transportationBids.createdAt));

  const ratings = await getRatingSummaries(
    db,
    "TRANSPORT_COMPANY",
    rows.map((r) => r.companyId),
  );
  const options: CarrierOption[] = rows.map(({ companyId, ...r }) => ({
    ...r,
    rating: ratings.get(companyId) ?? { average: null, count: 0 },
  }));

  const purchased = (PURCHASED as readonly string[]).includes(order.orderStatus);
  return {
    options,
    selectedBidId: order.selectedTransportationBidId,
    canSelect: purchased && !order.selectedTransportationBidId,
  };
}

export async function selectTransport(
  db: Db,
  buyer: { profileId: string; userId: string },
  orderId: string,
  bidId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyer.profileId)))
      .for("update");
    if (!order) throw new DomainError("NOT_FOUND", "Order not found");
    if (!(PURCHASED as readonly string[]).includes(order.orderStatus)) {
      throw new DomainError("NOT_PURCHASED", "You can choose a carrier once your purchase is paid");
    }
    if (order.selectedTransportationBidId) {
      throw new DomainError(
        "TRANSPORT_LOCKED",
        "A carrier has already been selected for this order. The choice is final.",
      );
    }

    // lock order -> bid
    const [bid] = await tx
      .select()
      .from(s.transportationBids)
      .where(eq(s.transportationBids.id, bidId))
      .for("update");
    if (
      !bid ||
      bid.listingId !== order.listingId ||
      (bid.status !== "ACTIVE" && bid.status !== "SELECTED")
    ) {
      throw new DomainError(
        "BID_NOT_APPLICABLE",
        "That transportation option is not available for this order",
      );
    }

    // A bid stays SELECTED (locked against edit/withdraw) for good; other buyers may choose it too.
    await tx
      .update(s.transportationBids)
      .set({ status: "SELECTED" })
      .where(eq(s.transportationBids.id, bidId));
    await tx
      .update(s.orders)
      .set({ selectedTransportationBidId: bidId, transportSelectedAt: new Date() })
      .where(eq(s.orders.id, orderId));
    await tx.insert(s.orderEvents).values({
      orderId,
      type: "TRANSPORT_SELECTED",
      actorUserId: buyer.userId,
      metadata: { bidId },
    });
    await transportSelected(tx, orderId, bidId);
  });
}

// ------------------------------------------------------------------ buyer: who is my carrier

export interface SelectedCarrier {
  companyName: string;
  contactName: string;
  phone: string;
  quotedAmount: string;
  notes: string | null;
}

/** The buyer may see the carrier's business contact once they have chosen it. */
export async function getSelectedCarrier(
  db: Db,
  buyerProfileId: string,
  orderId: string,
): Promise<SelectedCarrier | null> {
  const [row] = await db
    .select({
      companyName: s.transportCompanyProfiles.companyName,
      contactName: s.transportCompanyProfiles.contactName,
      phone: s.transportCompanyProfiles.phone,
      quotedAmount: s.transportationBids.quotedAmount,
      notes: s.transportationBids.notes,
    })
    .from(s.orders)
    .innerJoin(
      s.transportationBids,
      eq(s.orders.selectedTransportationBidId, s.transportationBids.id),
    )
    .innerJoin(
      s.transportCompanyProfiles,
      eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
    )
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyerProfileId)));
  return row ?? null;
}

// ------------------------------------------------------------------ transport company: awarded loads

/**
 * THE ONLY shape in which order data reaches a transportation company. It is deliberately narrow:
 * no buyer or farmer email, no payment amounts or provider references. A company is only ever shown
 * orders whose buyer selected ITS bid, and the buyer's name and phone (plus the farmer's contact,
 * for pickup coordination) are included only at that point.
 */
export interface TransportLoadView {
  orderId: string;
  orderNumber: number | null;
  /** Bushels the buyer purchased. If less than the whole load, carrier and buyer agree the price. */
  quantity: string;
  quotedAmount: string;
  bidNotes: string | null;
  listing: {
    commodityType: string;
    gradeQuality: string;
    location: string;
    pickupAvailability: string;
  };
  farmer: {
    name: string;
    farmName: string | null;
    phone: string;
    addressLine: string | null;
    city: string | null;
    state: string | null;
  };
  buyer: { name: string; company: string | null; phone: string } | null;
  selectedAt: Date | null;
}

interface LoadRow {
  orderId: string;
  orderNumber: number | null;
  paymentStatus: string;
  quantity: string;
  quotedAmount: string;
  bidNotes: string | null;
  commodityType: string;
  gradeQuality: string;
  location: string;
  pickupAvailability: string;
  farmerName: string;
  farmName: string | null;
  farmerPhone: string;
  farmerAddress: string | null;
  farmerCity: string | null;
  farmerState: string | null;
  buyerName: string;
  buyerCompany: string | null;
  buyerPhone: string;
  selectedAt: Date | null;
}

/** Pure mapping: the privacy rule lives here so it can be unit-tested exhaustively. */
export function toTransportLoadView(r: LoadRow): TransportLoadView {
  // Selection is only possible after payment; the check is defence in depth.
  const paid = r.paymentStatus === "SUCCEEDED";
  return {
    orderId: r.orderId,
    orderNumber: r.orderNumber,
    quantity: r.quantity,
    quotedAmount: r.quotedAmount,
    bidNotes: r.bidNotes,
    listing: {
      commodityType: r.commodityType,
      gradeQuality: r.gradeQuality,
      location: r.location,
      pickupAvailability: r.pickupAvailability,
    },
    farmer: {
      name: r.farmerName,
      farmName: r.farmName,
      phone: r.farmerPhone,
      addressLine: r.farmerAddress,
      city: r.farmerCity,
      state: r.farmerState,
    },
    buyer: paid ? { name: r.buyerName, company: r.buyerCompany, phone: r.buyerPhone } : null,
    selectedAt: r.selectedAt,
  };
}

const loadColumns = {
  orderId: s.orders.id,
  orderNumber: s.orders.orderNumber,
  paymentStatus: s.orders.paymentStatus,
  quantity: s.orders.purchasedQuantity,
  quotedAmount: s.transportationBids.quotedAmount,
  bidNotes: s.transportationBids.notes,
  commodityType: s.listings.commodityType,
  gradeQuality: s.listings.gradeQuality,
  location: s.listings.location,
  pickupAvailability: s.listings.pickupAvailability,
  farmerName: s.farmerProfiles.fullName,
  farmName: s.farmerProfiles.farmName,
  farmerPhone: s.farmerProfiles.phone,
  farmerAddress: s.farmerProfiles.addressLine,
  farmerCity: s.farmerProfiles.city,
  farmerState: s.farmerProfiles.state,
  buyerName: s.buyerProfiles.fullName,
  buyerCompany: s.buyerProfiles.companyName,
  buyerPhone: s.buyerProfiles.phone,
  selectedAt: s.orders.transportSelectedAt,
};

function loadsBase(db: Db) {
  return db
    .select(loadColumns)
    .from(s.orders)
    .innerJoin(
      s.transportationBids,
      eq(s.orders.selectedTransportationBidId, s.transportationBids.id),
    )
    .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
    .innerJoin(s.farmerProfiles, eq(s.orders.farmerProfileId, s.farmerProfiles.id))
    .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id));
}

const loadFilter = (companyProfileId: string) =>
  and(
    eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
    inArray(s.orders.orderStatus, [...PURCHASED]),
  );

export async function getTransportLoads(
  db: Db,
  companyProfileId: string,
  q: { page: number; pageSize: number },
): Promise<Page<TransportLoadView>> {
  const where = loadFilter(companyProfileId);
  const [rows, [count]] = await Promise.all([
    loadsBase(db)
      .where(where)
      .orderBy(desc(s.orders.transportSelectedAt), desc(s.orders.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.orders)
      .innerJoin(
        s.transportationBids,
        eq(s.orders.selectedTransportationBidId, s.transportationBids.id),
      )
      .where(where),
  ]);
  return {
    rows: rows.map(toTransportLoadView),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Company-scoped: another carrier's load looks like a missing one. */
export async function getTransportLoad(
  db: Db,
  companyProfileId: string,
  orderId: string,
): Promise<TransportLoadView | null> {
  const [row] = await loadsBase(db).where(
    and(loadFilter(companyProfileId), eq(s.orders.id, orderId)),
  );
  return row ? toTransportLoadView(row) : null;
}

export async function getAwardedLoadCount(db: Db, companyProfileId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.orders)
    .innerJoin(
      s.transportationBids,
      eq(s.orders.selectedTransportationBidId, s.transportationBids.id),
    )
    .where(loadFilter(companyProfileId));
  return row.n;
}
