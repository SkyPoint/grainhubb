import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { bidPlaced } from "./events";
import { assertCarrierMayBid } from "./memberships";
import {
  canBidOnOrder,
  canModifyBid,
  canWithdrawBid,
  isOpenForFreight,
  type RuleResult,
} from "@/lib/domain/rules";
import { dec, toMoney, toUnitPrice } from "@/lib/money/decimal";
import { loadWeightLb, quoteTotal } from "@/lib/domain/freight";
import type { BidStatus } from "@/lib/constants/enums";
import type { BidFormInput, FreightLoadsQuery, MyBidsQuery } from "@/features/bids/schemas";
import type { Tx } from "./inventory";
import type { Page } from "./listings";

type Db = NodePgDatabase<Record<string, unknown>>;
export type BidRow = typeof s.transportationBids.$inferSelect;

/**
 * Turns the carrier's rate into the stored total quote for this load. Weight-based methods use the
 * order's quantity (tons for hay, standard bushel weights for grain). A flat rate is the total.
 */
async function priceBid(tx: Tx, order: typeof s.orders.$inferSelect, input: BidFormInput) {
  const method = input.pricingMethod ?? "FLAT";
  const rate = input.rate ?? input.quotedAmount;
  if (rate === undefined)
    throw new DomainError("INVALID_BID", "Enter your rate", { rate: "Enter your rate" });
  const [listing] = await tx
    .select({ commodityType: s.listings.commodityType, quantityUnit: s.listings.quantityUnit })
    .from(s.listings)
    .where(eq(s.listings.id, order.listingId));
  if (!listing) throw new DomainError("NOT_FOUND", "Load not found");
  const total = quoteTotal(method, rate, {
    commodity: listing.commodityType,
    quantity: order.purchasedQuantity,
    unit: listing.quantityUnit,
  });
  if (total.lte(0) || total.gt(10_000_000)) {
    throw new DomainError("INVALID_BID", "That rate gives a total outside the allowed range", {
      rate: "Total must be between $0.01 and $10,000,000",
    });
  }
  return {
    quotedAmount: toMoney(total),
    pricingMethod: method,
    rate: method === "FLAT" ? null : toUnitPrice(dec(rate)),
  };
}

function assertRule(result: RuleResult): void {
  if (!result.ok) throw new DomainError(result.code, result.message);
}

const isUniqueViolation = (err: unknown) =>
  (err as { cause?: { code?: string }; code?: string }).cause?.code === "23505";

const PURCHASED = ["PAID", "COMPLETED"] as const;
const LIVE: BidStatus[] = ["ACTIVE", "SELECTED"];

// ------------------------------------------------------------------ commands (transport company)

/**
 * Client rule: carriers bid on a PAID order once the buyer has said where it is going. One live bid
 * per company per load; a withdrawn bid can be replaced by a new one.
 */
export async function placeBid(
  db: Db,
  companyProfileId: string,
  orderId: string,
  input: BidFormInput,
): Promise<BidRow> {
  try {
    return await db.transaction(async (tx) => {
      // FOR SHARE blocks a concurrent carrier selection (which takes FOR UPDATE) while we validate.
      const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for("share");
      if (!order) throw new DomainError("NOT_FOUND", "Load not found");
      assertRule(canBidOnOrder(order));
      await assertCarrierMayBid(tx, companyProfileId);

      const [bid] = await tx
        .insert(s.transportationBids)
        .values({
          listingId: order.listingId,
          orderId,
          transportCompanyProfileId: companyProfileId,
          ...(await priceBid(tx, order, input)),
          notes: input.notes ?? null,
        })
        .returning();
      await bidPlaced(tx, bid);
      return bid;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new DomainError(
        "ALREADY_BID",
        "You already have an active bid on this load. Edit it instead.",
      );
    }
    throw err;
  }
}

async function lockOwnBid(tx: Tx, companyProfileId: string, bidId: string): Promise<BidRow> {
  const [bid] = await tx
    .select()
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.id, bidId),
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
      ),
    )
    .for("update");
  if (!bid) throw new DomainError("NOT_FOUND", "Bid not found");
  return bid;
}

export async function updateBid(
  db: Db,
  companyProfileId: string,
  bidId: string,
  input: BidFormInput,
): Promise<BidRow> {
  return db.transaction(async (tx) => {
    // Lock order -> bid, the same order selectTransport uses, so the two can never deadlock.
    const [probe] = await tx
      .select({ orderId: s.transportationBids.orderId })
      .from(s.transportationBids)
      .where(
        and(
          eq(s.transportationBids.id, bidId),
          eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
        ),
      );
    if (!probe) throw new DomainError("NOT_FOUND", "Bid not found");
    const [order] = probe.orderId
      ? await tx.select().from(s.orders).where(eq(s.orders.id, probe.orderId)).for("share")
      : [];
    const bid = await lockOwnBid(tx, companyProfileId, bidId);
    if (!order) throw new DomainError("LOAD_NOT_OPEN", "This bid can no longer be edited");
    assertRule(canModifyBid(bid, order));

    const [updated] = await tx
      .update(s.transportationBids)
      .set({
        ...(await priceBid(tx, order, input)),
        notes: input.notes ?? null,
      })
      .where(eq(s.transportationBids.id, bidId))
      .returning();
    return updated;
  });
}

export async function withdrawBid(
  db: Db,
  companyProfileId: string,
  bidId: string,
): Promise<BidRow> {
  return db.transaction(async (tx) => {
    const bid = await lockOwnBid(tx, companyProfileId, bidId);
    assertRule(canWithdrawBid(bid));

    const [updated] = await tx
      .update(s.transportationBids)
      .set({ status: "WITHDRAWN", withdrawnAt: new Date() })
      .where(eq(s.transportationBids.id, bidId))
      .returning();
    return updated;
  });
}

// ------------------------------------------------------------------ queries (transport company)

/**
 * What a carrier sees about a load while bidding: enough to price the haul, nothing personal. The
 * buyer's name, phone and street address are released only to the carrier the buyer selects
 * (see TransportLoadView).
 */
export interface FreightLoad {
  orderId: string;
  orderNumber: number | null;
  commodityType: string;
  gradeQuality: string;
  /** Quantity purchased (bushels, or tons for hay): exactly what is being hauled. */
  quantity: string;
  quantityUnit: "BUSHEL" | "TON";
  /** Approximate weight in pounds, so a carrier can price per ton / cwt. */
  approxWeightLb: number;
  pickupLocation: string;
  pickupAvailability: string;
  destination: { city: string | null; state: string | null; postalCode: string | null };
  requestedAt: Date | null;
  /** Still taking bids (paid, destination given, no carrier chosen). */
  open: boolean;
  /** Companies with a live bid, this one included. Competitor amounts are never exposed. */
  liveBidCount: number;
}

const freightColumns = {
  orderId: s.orders.id,
  orderNumber: s.orders.orderNumber,
  orderStatus: s.orders.orderStatus,
  freightRequestedAt: s.orders.freightRequestedAt,
  selectedTransportationBidId: s.orders.selectedTransportationBidId,
  quantity: s.orders.purchasedQuantity,
  quantityUnit: s.listings.quantityUnit,
  deliveryCity: s.orders.deliveryCity,
  deliveryState: s.orders.deliveryState,
  deliveryPostalCode: s.orders.deliveryPostalCode,
  commodityType: s.listings.commodityType,
  gradeQuality: s.listings.gradeQuality,
  pickupLocation: s.listings.location,
  pickupAvailability: s.listings.pickupAvailability,
};

type FreightRow = {
  orderId: string;
  orderNumber: number | null;
  orderStatus: (typeof s.orders.$inferSelect)["orderStatus"];
  freightRequestedAt: Date | null;
  selectedTransportationBidId: string | null;
  quantity: string;
  quantityUnit: "BUSHEL" | "TON";
  deliveryCity: string | null;
  deliveryState: string | null;
  deliveryPostalCode: string | null;
  commodityType: string;
  gradeQuality: string;
  pickupLocation: string;
  pickupAvailability: string;
};

function toFreightLoad(r: FreightRow, liveBidCount: number): FreightLoad {
  return {
    orderId: r.orderId,
    orderNumber: r.orderNumber,
    commodityType: r.commodityType,
    gradeQuality: r.gradeQuality,
    quantity: r.quantity,
    quantityUnit: r.quantityUnit,
    approxWeightLb: Math.round(
      loadWeightLb(r.commodityType, r.quantity, r.quantityUnit).toNumber(),
    ),
    pickupLocation: r.pickupLocation,
    pickupAvailability: r.pickupAvailability,
    destination: { city: r.deliveryCity, state: r.deliveryState, postalCode: r.deliveryPostalCode },
    requestedAt: r.freightRequestedAt,
    open: isOpenForFreight(r),
    liveBidCount,
  };
}

async function liveBidCounts(db: Db, orderIds: string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select({ orderId: s.transportationBids.orderId, n: sql<number>`count(*)::int` })
    .from(s.transportationBids)
    .where(
      and(
        inArray(s.transportationBids.orderId, orderIds),
        inArray(s.transportationBids.status, LIVE),
      ),
    )
    .groupBy(s.transportationBids.orderId);
  return new Map(rows.map((r) => [r.orderId as string, r.n]));
}

async function companyBids(
  db: Db,
  companyProfileId: string,
  orderIds: string[],
): Promise<Map<string, BidRow>> {
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
        inArray(s.transportationBids.orderId, orderIds),
      ),
    )
    .orderBy(desc(s.transportationBids.updatedAt));
  // Newest first, so a live bid wins over an older withdrawn one.
  const byOrder = new Map<string, BidRow>();
  for (const b of rows) if (b.orderId && !byOrder.has(b.orderId)) byOrder.set(b.orderId, b);
  return byOrder;
}

const openForFreight = and(
  inArray(s.orders.orderStatus, [...PURCHASED]),
  isNotNull(s.orders.freightRequestedAt),
  isNull(s.orders.selectedTransportationBidId),
);

export interface FreightLoadRow {
  load: FreightLoad;
  myBid: BidRow | null;
}

/** Loads open for bids, newest first, with this company's own bid (if any) on each. */
export async function getOpenFreightLoads(
  db: Db,
  companyProfileId: string,
  q: FreightLoadsQuery,
): Promise<Page<FreightLoadRow>> {
  const [rows, [count]] = await Promise.all([
    db
      .select(freightColumns)
      .from(s.orders)
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .where(openForFreight)
      .orderBy(desc(s.orders.freightRequestedAt), desc(s.orders.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.orders)
      .where(openForFreight),
  ]);
  const ids = rows.map((r) => r.orderId);
  const [counts, mine] = await Promise.all([
    liveBidCounts(db, ids),
    companyBids(db, companyProfileId, ids),
  ]);
  return {
    rows: rows.map((r) => ({
      load: toFreightLoad(r, counts.get(r.orderId) ?? 0),
      myBid: mine.get(r.orderId) ?? null,
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function countOpenFreightLoads(db: Db): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.orders)
    .where(openForFreight);
  return row.n;
}

/**
 * One load as a bidding carrier sees it. Visible while it is open, and afterwards only to companies
 * that bid on it (so they can see how it ended). Anything else looks like a missing load.
 */
export async function getFreightLoad(
  db: Db,
  companyProfileId: string,
  orderId: string,
): Promise<FreightLoadRow | null> {
  const [row] = await db
    .select(freightColumns)
    .from(s.orders)
    .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
    .where(and(eq(s.orders.id, orderId), isNotNull(s.orders.freightRequestedAt)));
  if (!row) return null;
  const [counts, mine] = await Promise.all([
    liveBidCounts(db, [orderId]),
    companyBids(db, companyProfileId, [orderId]),
  ]);
  const myBid = mine.get(orderId) ?? null;
  const load = toFreightLoad(row, counts.get(orderId) ?? 0);
  if (!load.open && !myBid) return null;
  return { load, myBid };
}

export interface MyBidRow {
  bid: BidRow;
  load: FreightLoad;
}

export async function getMyBids(
  db: Db,
  companyProfileId: string,
  q: MyBidsQuery,
): Promise<Page<MyBidRow>> {
  const where = and(
    eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
    q.status ? eq(s.transportationBids.status, q.status) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({ bid: s.transportationBids, load: freightColumns })
      .from(s.transportationBids)
      .innerJoin(s.orders, eq(s.transportationBids.orderId, s.orders.id))
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .where(where)
      .orderBy(desc(s.transportationBids.updatedAt), desc(s.transportationBids.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.transportationBids)
      .innerJoin(s.orders, eq(s.transportationBids.orderId, s.orders.id))
      .where(where),
  ]);
  const counts = await liveBidCounts(
    db,
    rows.map((r) => r.load.orderId),
  );
  return {
    rows: rows.map((r) => ({
      bid: r.bid,
      load: toFreightLoad(r.load, counts.get(r.load.orderId) ?? 0),
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Ownership-scoped: the load a company's bid belongs to (null for other companies' bids). */
export async function getMyBidOrderId(
  db: Db,
  companyProfileId: string,
  bidId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ orderId: s.transportationBids.orderId })
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.id, bidId),
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
      ),
    );
  return row?.orderId ?? null;
}

export async function getTransportBidCounts(
  db: Db,
  companyProfileId: string,
): Promise<Record<BidStatus, number>> {
  const rows = await db
    .select({ status: s.transportationBids.status, n: sql<number>`count(*)::int` })
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
        isNotNull(s.transportationBids.orderId),
      ),
    )
    .groupBy(s.transportationBids.status);
  const counts: Record<BidStatus, number> = {
    ACTIVE: 0,
    SELECTED: 0,
    WITHDRAWN: 0,
    NOT_SELECTED: 0,
  };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}
