import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { bidsNotSelected, freightRequested, transportSelected } from "./events";
import type { BidStatus, PricingMethod } from "@/lib/constants/enums";
import type { DeliveryDestinationInput } from "@/features/orders/schemas";
import type { Page } from "./listings";
import { getRatingSummaries, type RatingSummary } from "./reviews";

type Db = NodePgDatabase<Record<string, unknown>>;

/** Orders that count as a finalized purchase (the platform's success state). */
const PURCHASED = ["PAID", "COMPLETED"] as const;

// ------------------------------------------------------------------ buyer: freight AFTER purchase

/**
 * Client rule: freight is bid AFTER the purchase, because carriers need to know where the load is
 * going. The buyer opens a paid order to carriers by giving a delivery destination. It is optional
 * (buyers with their own carrier simply skip it). The destination can be corrected until the first
 * bid arrives; after that the quotes depend on it, so it is fixed.
 */
export async function requestFreightQuotes(
  db: Db,
  buyer: { profileId: string; userId: string },
  orderId: string,
  destination: DeliveryDestinationInput,
): Promise<{ firstRequest: boolean }> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyer.profileId)))
      .for("update");
    if (!order) throw new DomainError("NOT_FOUND", "Order not found");
    if (!(PURCHASED as readonly string[]).includes(order.orderStatus)) {
      throw new DomainError(
        "NOT_PURCHASED",
        "You can request freight quotes once your purchase is paid",
      );
    }
    if (order.selectedTransportationBidId) {
      throw new DomainError("TRANSPORT_LOCKED", "A carrier has already been selected");
    }
    const firstRequest = order.freightRequestedAt === null;
    if (!firstRequest) {
      // placeBid holds the order FOR SHARE, so no bid can slip in while we hold FOR UPDATE.
      const [live] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(s.transportationBids)
        .where(
          and(
            eq(s.transportationBids.orderId, orderId),
            inArray(s.transportationBids.status, ["ACTIVE", "SELECTED"]),
          ),
        );
      if (live.n > 0) {
        throw new DomainError(
          "DESTINATION_LOCKED",
          "Carriers have already quoted this destination, so it can no longer be changed",
        );
      }
    }

    const [updated] = await tx
      .update(s.orders)
      .set({
        deliveryAddressLine: destination.addressLine,
        deliveryCity: destination.city,
        deliveryState: destination.state,
        deliveryPostalCode: destination.postalCode,
        freightRequestedAt: order.freightRequestedAt ?? new Date(),
      })
      .where(eq(s.orders.id, orderId))
      .returning();
    await tx.insert(s.orderEvents).values({
      orderId,
      type: firstRequest ? "FREIGHT_REQUESTED" : "DESTINATION_UPDATED",
      actorUserId: buyer.userId,
      metadata: { city: destination.city, state: destination.state },
    });
    if (firstRequest) await freightRequested(tx, updated);
    return { firstRequest };
  });
}

export interface CarrierOption {
  bidId: string;
  companyName: string;
  quotedAmount: string;
  /** How the carrier priced it; the buyer sees the rate ("$3.20 / bushel"), not just the total. */
  pricingMethod: PricingMethod;
  rate: string | null;
  notes: string | null;
  rating: RatingSummary;
}

export interface FreightStatus {
  /** Live quotes on this order, cheapest first. */
  options: CarrierOption[];
  selectedBidId: string | null;
  /** The buyer may ask carriers for quotes (paid, no carrier chosen). */
  canRequest: boolean;
  /** Quotes have been requested: the order is (or was) open to carriers. */
  requested: boolean;
  /** The destination can still be corrected (no bids yet). */
  canEditDestination: boolean;
  /** At least one quote to choose from and no choice made yet. */
  canSelect: boolean;
  destination: {
    addressLine: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
  };
}

/**
 * The buyer's freight panel. Selecting is optional and FINAL: the choice cannot be changed or
 * cancelled, and the carrier cannot decline.
 */
export async function getFreightStatus(
  db: Db,
  buyerProfileId: string,
  orderId: string,
): Promise<FreightStatus | null> {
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
      pricingMethod: s.transportationBids.pricingMethod,
      rate: s.transportationBids.rate,
      notes: s.transportationBids.notes,
    })
    .from(s.transportationBids)
    .innerJoin(
      s.transportCompanyProfiles,
      eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
    )
    .where(
      and(
        eq(s.transportationBids.orderId, order.id),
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
  const unselected = !order.selectedTransportationBidId;
  const requested = order.freightRequestedAt !== null;
  return {
    options,
    selectedBidId: order.selectedTransportationBidId,
    canRequest: purchased && unselected,
    requested,
    canEditDestination: purchased && unselected && options.length === 0,
    canSelect: purchased && unselected && requested && options.length > 0,
    destination: {
      addressLine: order.deliveryAddressLine,
      city: order.deliveryCity,
      state: order.deliveryState,
      postalCode: order.deliveryPostalCode,
    },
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
    if (!bid || bid.orderId !== order.id || bid.status !== "ACTIVE") {
      throw new DomainError(
        "BID_NOT_APPLICABLE",
        "That transportation option is not available for this order",
      );
    }

    // The chosen bid is locked for good; every other live bid on this load is closed.
    await tx
      .update(s.transportationBids)
      .set({ status: "SELECTED" })
      .where(eq(s.transportationBids.id, bidId));
    const others = await tx
      .update(s.transportationBids)
      .set({ status: "NOT_SELECTED" })
      .where(
        and(
          eq(s.transportationBids.orderId, orderId),
          eq(s.transportationBids.status, "ACTIVE"),
          ne(s.transportationBids.id, bidId),
        ),
      )
      .returning();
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
    await bidsNotSelected(tx, order, others);
  });
}

// ------------------------------------------------------------------ buyer: all freight quotes in one place

export type FreightQuotesView = "all" | "open" | "chosen";

export interface BuyerFreightQuote {
  bidId: string;
  companyName: string;
  quotedAmount: string;
  pricingMethod: PricingMethod;
  rate: string | null;
  notes: string | null;
  status: BidStatus;
  createdAt: Date;
  rating: RatingSummary;
}

export interface BuyerFreightLoad {
  orderId: string;
  orderNumber: number | null;
  commodityType: string;
  gradeQuality: string;
  quantity: string;
  pickupLocation: string;
  destination: { city: string | null; state: string | null; postalCode: string | null };
  requestedAt: Date | null;
  selectedBidId: string | null;
  /** Every quote that was not withdrawn, cheapest first. */
  quotes: BuyerFreightQuote[];
}

export interface BuyerFreightPage extends Page<BuyerFreightLoad> {
  counts: Record<FreightQuotesView, number>;
  /** Paid orders whose buyer has not asked carriers for quotes (and has no carrier). */
  notRequested: number;
}

/**
 * Every load the buyer has sent out for quotes, with the quotes on each: one place to compare
 * carriers across orders. Buyer-scoped; carrier contact details are not part of it.
 */
export async function getBuyerFreightQuotes(
  db: Db,
  buyerProfileId: string,
  q: { view: FreightQuotesView; page: number; pageSize: number },
): Promise<BuyerFreightPage> {
  const mine = and(
    eq(s.orders.buyerProfileId, buyerProfileId),
    inArray(s.orders.orderStatus, [...PURCHASED]),
  );
  const requested = and(mine, isNotNull(s.orders.freightRequestedAt));
  const byView: Record<FreightQuotesView, SQL | undefined> = {
    all: requested,
    open: and(requested, isNull(s.orders.selectedTransportationBidId)),
    chosen: and(requested, isNotNull(s.orders.selectedTransportationBidId)),
  };
  const countOf = (where: SQL | undefined) =>
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.orders)
      .where(where)
      .then(([r]) => r.n);

  const [rows, all, open, chosen, notRequested] = await Promise.all([
    db
      .select({
        orderId: s.orders.id,
        orderNumber: s.orders.orderNumber,
        quantity: s.orders.purchasedQuantity,
        city: s.orders.deliveryCity,
        state: s.orders.deliveryState,
        postalCode: s.orders.deliveryPostalCode,
        requestedAt: s.orders.freightRequestedAt,
        selectedBidId: s.orders.selectedTransportationBidId,
        commodityType: s.listings.commodityType,
        gradeQuality: s.listings.gradeQuality,
        pickupLocation: s.listings.location,
      })
      .from(s.orders)
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .where(byView[q.view])
      .orderBy(desc(s.orders.freightRequestedAt), desc(s.orders.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    countOf(byView.all),
    countOf(byView.open),
    countOf(byView.chosen),
    countOf(
      and(mine, isNull(s.orders.freightRequestedAt), isNull(s.orders.selectedTransportationBidId)),
    ),
  ]);

  const ids = rows.map((r) => r.orderId);
  const bids = ids.length
    ? await db
        .select({
          orderId: s.transportationBids.orderId,
          bidId: s.transportationBids.id,
          companyId: s.transportCompanyProfiles.id,
          companyName: s.transportCompanyProfiles.companyName,
          quotedAmount: s.transportationBids.quotedAmount,
          pricingMethod: s.transportationBids.pricingMethod,
          rate: s.transportationBids.rate,
          notes: s.transportationBids.notes,
          status: s.transportationBids.status,
          createdAt: s.transportationBids.createdAt,
        })
        .from(s.transportationBids)
        .innerJoin(
          s.transportCompanyProfiles,
          eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
        )
        .where(
          and(
            inArray(s.transportationBids.orderId, ids),
            ne(s.transportationBids.status, "WITHDRAWN"),
          ),
        )
        .orderBy(asc(s.transportationBids.quotedAmount), asc(s.transportationBids.createdAt))
    : [];
  const ratings = await getRatingSummaries(db, "TRANSPORT_COMPANY", [
    ...new Set(bids.map((b) => b.companyId)),
  ]);

  return {
    rows: rows.map((r) => ({
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      commodityType: r.commodityType,
      gradeQuality: r.gradeQuality,
      quantity: r.quantity,
      pickupLocation: r.pickupLocation,
      destination: { city: r.city, state: r.state, postalCode: r.postalCode },
      requestedAt: r.requestedAt,
      selectedBidId: r.selectedBidId,
      quotes: bids
        .filter((b) => b.orderId === r.orderId)
        .map((b) => ({
          bidId: b.bidId,
          companyName: b.companyName,
          quotedAmount: b.quotedAmount,
          pricingMethod: b.pricingMethod,
          rate: b.rate,
          notes: b.notes,
          status: b.status,
          createdAt: b.createdAt,
          rating: ratings.get(b.companyId) ?? { average: null, count: 0 },
        })),
    })),
    total: { all, open, chosen }[q.view],
    page: q.page,
    pageSize: q.pageSize,
    counts: { all, open, chosen },
    notRequested,
  };
}

/** Loads with at least one quote and no carrier chosen yet: what the buyer should act on. */
export async function countFreightAwaitingChoice(db: Db, buyerProfileId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${s.orders.id})::int` })
    .from(s.orders)
    .innerJoin(s.transportationBids, eq(s.transportationBids.orderId, s.orders.id))
    .where(
      and(
        eq(s.orders.buyerProfileId, buyerProfileId),
        inArray(s.orders.orderStatus, [...PURCHASED]),
        isNull(s.orders.selectedTransportationBidId),
        eq(s.transportationBids.status, "ACTIVE"),
      ),
    );
  return row.n;
}

// ------------------------------------------------------------------ buyer: who is my carrier

export interface SelectedCarrier {
  companyName: string;
  contactName: string;
  phone: string;
  quotedAmount: string;
  pricingMethod: PricingMethod;
  rate: string | null;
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
      pricingMethod: s.transportationBids.pricingMethod,
      rate: s.transportationBids.rate,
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
 * orders whose buyer selected ITS bid, and the buyer's name, phone and street address (plus the
 * farmer's contact, for pickup coordination) are included only at that point. While bidding, a
 * carrier sees the much narrower FreightLoad (see bids.ts).
 */
export interface TransportLoadView {
  orderId: string;
  orderNumber: number | null;
  /** Bushels the buyer purchased: exactly what the quote covers. */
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
  /** Full delivery address: the street line is released only to the selected carrier. */
  destination: {
    addressLine: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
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
  deliveryAddressLine: string | null;
  deliveryCity: string | null;
  deliveryState: string | null;
  deliveryPostalCode: string | null;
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
    destination: {
      addressLine: paid ? r.deliveryAddressLine : null,
      city: r.deliveryCity,
      state: r.deliveryState,
      postalCode: r.deliveryPostalCode,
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
  deliveryAddressLine: s.orders.deliveryAddressLine,
  deliveryCity: s.orders.deliveryCity,
  deliveryState: s.orders.deliveryState,
  deliveryPostalCode: s.orders.deliveryPostalCode,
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
