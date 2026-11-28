import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { calculateCheckout, validatePurchase, type RuleResult } from "@/lib/domain/rules";
import { perTonFee, resolveFeeTier, shortTons, type FeeSchedule } from "@/lib/domain/pricing";
import { getBuyerMembership } from "./memberships";
import { toQuantity, toUnitPrice } from "@/lib/money/decimal";
import type { OrderStatus } from "@/lib/constants/enums";
import { offersClosed, paymentConfirmed, reservationExpired } from "./events";
import { commitStock, lockListing, releaseStock, reserveStock, type Tx } from "./inventory";
import { toInventory, type ListingRow, type Page } from "./listings";
import type { MaybeTracer } from "./trace";

type Db = NodePgDatabase<Record<string, unknown>>;
export type OrderRow = typeof s.orders.$inferSelect;
export type ReservationRow = typeof s.inventoryReservations.$inferSelect;

export interface PurchaseOptions {
  /** How long a reservation holds stock before the expiry job releases it. */
  reservationMinutes: number;
  /** Per-short-ton fee rates (admin settings). The buyer's plan picks which one applies. */
  fees: FeeSchedule;
  /** Injectable clock for tests and the lab. */
  now?: Date;
}

function assertRule(result: RuleResult): void {
  if (!result.ok) throw new DomainError(result.code, result.message);
}

async function addOrderEvent(
  tx: Tx,
  orderId: string,
  type: string,
  actorUserId: string | null,
  metadata: Record<string, unknown>,
  t?: MaybeTracer,
) {
  t?.step("write", `INSERT order_events (${type})`, metadata);
  await tx.insert(s.orderEvents).values({ orderId, type, actorUserId, metadata });
}

/**
 * Shared by direct purchase and offer acceptance. The caller MUST already hold the listing lock.
 * Atomically: move stock available->reserved, create the order, create the reservation (with an
 * expiry), and append history events. If anything fails the whole transaction rolls back.
 */
export async function createReservedOrder(
  tx: Tx,
  listing: ListingRow,
  input: {
    buyerProfileId: string;
    buyerUserId: string | null;
    quantity: string;
    pricePerBushel: string;
    offerId?: string;
  },
  opts: PurchaseOptions,
  t?: MaybeTracer,
): Promise<{ order: OrderRow; reservation: ReservationRow }> {
  await reserveStock(tx, listing, input.quantity, t);

  const now = opts.now ?? new Date();
  const membership = await getBuyerMembership(tx, input.buyerProfileId, now);
  const { tier, ratePerTon } = resolveFeeTier(opts.fees, membership);
  const tons = shortTons(listing.commodityType, input.quantity, listing.quantityUnit);
  const amounts = calculateCheckout(
    input.quantity,
    input.pricePerBushel,
    perTonFee(tons, ratePerTon),
  );
  t?.step("rule", "Server recalculates money (never trusts the browser)", {
    quantity: input.quantity,
    pricePerBushel: input.pricePerBushel,
    feeTons: tons,
    feeRatePerTon: ratePerTon,
    feeTier: tier,
    ...amounts,
  });

  t?.step("write", "INSERT orders (PENDING_PAYMENT)");
  const [order] = await tx
    .insert(s.orders)
    .values({
      listingId: listing.id,
      farmerProfileId: listing.farmerProfileId,
      buyerProfileId: input.buyerProfileId,
      offerId: input.offerId ?? null,
      purchasedQuantity: input.quantity,
      agreedPricePerBushel: input.pricePerBushel,
      commodityTotal: amounts.commodityTotal,
      platformFeeAmount: amounts.platformFeeAmount,
      checkoutTotal: amounts.checkoutTotal,
      feeTons: tons,
      feeRatePerTon: toUnitPrice(ratePerTon),
      feeTier: tier,
    })
    .returning();

  const expiresAt = new Date(now.getTime() + opts.reservationMinutes * 60_000);
  t?.step("write", "INSERT inventory_reservations (ACTIVE, with expires_at)", {
    expiresAt: expiresAt.toISOString(),
  });
  const [reservation] = await tx
    .insert(s.inventoryReservations)
    .values({
      listingId: listing.id,
      buyerProfileId: input.buyerProfileId,
      offerId: input.offerId ?? null,
      orderId: order.id,
      quantity: input.quantity,
      expiresAt,
    })
    .returning();

  await addOrderEvent(
    tx,
    order.id,
    "ORDER_CREATED",
    input.buyerUserId,
    {
      quantity: input.quantity,
      pricePerBushel: input.pricePerBushel,
      source: input.offerId ? "accepted_offer" : "direct_purchase",
    },
    t,
  );
  await addOrderEvent(
    tx,
    order.id,
    "INVENTORY_RESERVED",
    null,
    {
      quantity: input.quantity,
      expiresAt: expiresAt.toISOString(),
    },
    t,
  );

  return { order, reservation };
}

// ------------------------------------------------------------------ buy at asking price

export async function directPurchase(
  db: Db,
  buyer: { profileId: string; userId: string },
  listingId: string,
  quantity: number,
  opts: PurchaseOptions,
  t?: MaybeTracer,
): Promise<{ order: OrderRow; reservation: ReservationRow }> {
  const qty = toQuantity(quantity);
  t?.step("tx", "BEGIN");
  const result = await db.transaction(async (tx) => {
    const listing = await lockListing(tx, listingId, t);
    const check = validatePurchase(
      {
        status: listing.status,
        minPurchaseQuantity: listing.minPurchaseQuantity,
        ...toInventory(listing),
      },
      qty,
    );
    t?.step("rule", "validatePurchase(listing, quantity) on the locked, fresh row", {
      ok: check.ok,
      ...(check.ok ? {} : { code: check.code }),
    });
    assertRule(check);
    // Price is ALWAYS the listing's asking price read under the lock, never a client-sent value.
    return createReservedOrder(
      tx,
      listing,
      {
        buyerProfileId: buyer.profileId,
        buyerUserId: buyer.userId,
        quantity: qty,
        pricePerBushel: toUnitPrice(listing.askingPricePerBushel),
      },
      opts,
      t,
    );
  });
  t?.step("tx", "COMMIT - lock released, other waiting transactions proceed");
  return result;
}

// ------------------------------------------------------------------ cancel / expire (release stock)

/**
 * Releases an ACTIVE reservation back to available stock and closes the order.
 * Caller holds the listing lock and has locked the order row.
 */
async function releaseOrderReservation(
  tx: Tx,
  listing: ListingRow,
  order: OrderRow,
  reason: "BUYER_CANCELLED" | "EXPIRED",
  actorUserId: string | null,
  t?: MaybeTracer,
): Promise<boolean> {
  t?.step("lock", "SELECT reservation WHERE order_id = $1 FOR UPDATE");
  const [reservation] = await tx
    .select()
    .from(s.inventoryReservations)
    .where(eq(s.inventoryReservations.orderId, order.id))
    .for("update");
  if (!reservation || reservation.status !== "ACTIVE") {
    t?.step("rule", "Reservation is not ACTIVE: nothing to release", {
      status: reservation?.status ?? null,
    });
    return false;
  }

  await releaseStock(tx, listing, reservation.quantity, t);

  const now = new Date();
  const resStatus = reason === "EXPIRED" ? "EXPIRED" : "RELEASED";
  t?.step("write", `UPDATE inventory_reservations SET status = ${resStatus}`);
  await tx
    .update(s.inventoryReservations)
    .set({ status: resStatus, releasedAt: now })
    .where(eq(s.inventoryReservations.id, reservation.id));

  t?.step("write", "UPDATE orders SET status = CANCELLED, payment_status = CANCELLED/EXPIRED");
  await tx
    .update(s.orders)
    .set({
      orderStatus: "CANCELLED",
      paymentStatus: reason === "EXPIRED" ? "EXPIRED" : "CANCELLED",
    })
    .where(eq(s.orders.id, order.id));

  if (order.offerId) {
    t?.step("write", "UPDATE offers: the accepted offer can no longer be fulfilled");
    await tx
      .update(s.offers)
      .set({ status: reason === "EXPIRED" ? "EXPIRED" : "CANCELLED" })
      .where(and(eq(s.offers.id, order.offerId), eq(s.offers.status, "ACCEPTED")));
  }

  await addOrderEvent(
    tx,
    order.id,
    reason === "EXPIRED" ? "RESERVATION_EXPIRED" : "ORDER_CANCELLED",
    actorUserId,
    { quantity: reservation.quantity },
    t,
  );
  if (reason === "EXPIRED") await reservationExpired(tx, order);
  return true;
}

/** Admin cancellation of an unpaid order: same release path as a buyer cancelling. */
export async function adminCancelOrder(
  db: Db,
  admin: { id: string },
  orderId: string,
): Promise<{ buyerProfileId: string; orderNumber: number }> {
  const [probe] = await db
    .select({ listingId: s.orders.listingId })
    .from(s.orders)
    .where(eq(s.orders.id, orderId));
  if (!probe) throw new DomainError("NOT_FOUND", "Order not found");
  return db.transaction(async (tx) => {
    const listing = await lockListing(tx, probe.listingId);
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for("update");
    if (order.orderStatus !== "PENDING_PAYMENT" || order.paymentStatus !== "PENDING") {
      throw new DomainError("NOT_CANCELLABLE", "Only unpaid orders can be cancelled");
    }
    await releaseOrderReservation(tx, listing, order, "BUYER_CANCELLED", admin.id);
    return { buyerProfileId: order.buyerProfileId, orderNumber: order.orderNumber };
  });
}

export async function cancelOrder(
  db: Db,
  buyer: { profileId: string; userId: string },
  orderId: string,
  t?: MaybeTracer,
): Promise<void> {
  const [probe] = await db
    .select({ listingId: s.orders.listingId })
    .from(s.orders)
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyer.profileId)));
  if (!probe) throw new DomainError("NOT_FOUND", "Order not found");

  t?.step("tx", "BEGIN");
  await db.transaction(async (tx) => {
    const listing = await lockListing(tx, probe.listingId, t);
    t?.step("lock", "SELECT order FOR UPDATE");
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for("update");
    if (order.orderStatus !== "PENDING_PAYMENT" || order.paymentStatus !== "PENDING") {
      throw new DomainError("NOT_CANCELLABLE", "Only unpaid orders can be cancelled");
    }
    await releaseOrderReservation(tx, listing, order, "BUYER_CANCELLED", buyer.userId, t);
  });
  t?.step("tx", "COMMIT");
}

/**
 * Releases every ACTIVE reservation whose expires_at has passed and that has no successful payment.
 * Each reservation is handled in its OWN transaction so one failure never blocks the rest, and
 * two overlapping runs are safe: the second finds the reservation already EXPIRED (idempotent).
 */
export async function expireReservations(
  db: Db,
  opts: { now?: Date; batchSize?: number; listingId?: string } = {},
  t?: MaybeTracer,
): Promise<{ expired: number; skipped: number }> {
  const now = opts.now ?? new Date();
  t?.step("read", "Find ACTIVE reservations with expires_at <= now (cheap, no locks)", {
    now: now.toISOString(),
  });
  const candidates = await db
    .select({
      id: s.inventoryReservations.id,
      listingId: s.inventoryReservations.listingId,
      orderId: s.inventoryReservations.orderId,
    })
    .from(s.inventoryReservations)
    .where(
      and(
        eq(s.inventoryReservations.status, "ACTIVE"),
        lte(s.inventoryReservations.expiresAt, now),
        opts.listingId ? eq(s.inventoryReservations.listingId, opts.listingId) : undefined,
      ),
    )
    .orderBy(asc(s.inventoryReservations.expiresAt))
    .limit(opts.batchSize ?? 100);
  t?.step("result", `${candidates.length} candidate reservation(s)`);

  let expired = 0;
  let skipped = 0;
  for (const c of candidates) {
    if (!c.orderId) {
      skipped++;
      continue;
    }
    const orderId = c.orderId;
    const released = await db.transaction(async (tx) => {
      // 1) listing lock first (lock-order rule), 2) re-check everything under the lock.
      const listing = await lockListing(tx, c.listingId, t);
      const [order] = await tx
        .select()
        .from(s.orders)
        .where(eq(s.orders.id, orderId))
        .for("update");
      if (
        !order ||
        order.paymentStatus === "SUCCEEDED" ||
        order.orderStatus !== "PENDING_PAYMENT"
      ) {
        t?.step("rule", "Skipped: order was paid or already closed while we were looking", {
          orderStatus: order?.orderStatus,
          paymentStatus: order?.paymentStatus,
        });
        return false;
      }
      return releaseOrderReservation(tx, listing, order, "EXPIRED", null, t);
    });
    if (released) expired++;
    else skipped++;
  }
  return { expired, skipped };
}

// ------------------------------------------------------------------ payment success (used by Phase 6 webhook)

export interface FinalizeResult {
  /** false when this order had already been finalized (duplicate callback). */
  applied: boolean;
  order: OrderRow;
}

/**
 * SRS 15.3 payment-success pattern, idempotent: reserved -> sold, order PAID. PAID is the platform's
 * final success state (delivery and completion are out of scope).
 * Safe to call any number of times (and concurrently) for the same order: only the first applies.
 */
export async function finalizeOrderPaid(
  db: Db,
  orderId: string,
  meta: { providerReference?: string } = {},
  t?: MaybeTracer,
): Promise<FinalizeResult> {
  const [probe] = await db
    .select({ listingId: s.orders.listingId })
    .from(s.orders)
    .where(eq(s.orders.id, orderId));
  if (!probe) throw new DomainError("NOT_FOUND", "Order not found");

  t?.step("tx", "BEGIN");
  const result = await db.transaction(async (tx) => {
    const listing = await lockListing(tx, probe.listingId, t);
    t?.step("lock", "SELECT order FOR UPDATE");
    const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId)).for("update");

    if (order.paymentStatus === "SUCCEEDED") {
      t?.step("rule", "IDEMPOTENT: order already paid, doing nothing");
      return { applied: false, order };
    }
    if (order.orderStatus !== "PENDING_PAYMENT") {
      throw new DomainError("ORDER_CLOSED", "This order is no longer awaiting payment");
    }

    t?.step("lock", "SELECT reservation FOR UPDATE");
    const [reservation] = await tx
      .select()
      .from(s.inventoryReservations)
      .where(eq(s.inventoryReservations.orderId, orderId))
      .for("update");
    if (!reservation || reservation.status !== "ACTIVE") {
      throw new DomainError("RESERVATION_LOST", "The reservation is no longer active");
    }

    const afterCommit = await commitStock(tx, listing, reservation.quantity, t);
    t?.step("write", "UPDATE inventory_reservations SET status = COMMITTED");
    await tx
      .update(s.inventoryReservations)
      .set({ status: "COMMITTED" })
      .where(eq(s.inventoryReservations.id, reservation.id));

    t?.step("write", "UPDATE orders SET status = PAID, payment_status = SUCCEEDED");
    const [paid] = await tx
      .update(s.orders)
      .set({ orderStatus: "PAID", paymentStatus: "SUCCEEDED" })
      .where(eq(s.orders.id, orderId))
      .returning();
    await addOrderEvent(tx, orderId, "PAYMENT_CONFIRMED", null, { ...meta }, t);
    await paymentConfirmed(tx, paid);

    if (afterCommit.status === "SOLD") {
      // Nothing left to buy: pending offers can never be fulfilled, so close them.
      t?.step("write", "Listing sold out: close its pending offers");
      const closed = await tx
        .update(s.offers)
        .set({ status: "CANCELLED", respondedAt: new Date() })
        .where(and(eq(s.offers.listingId, listing.id), eq(s.offers.status, "PENDING")))
        .returning({ id: s.offers.id });
      await offersClosed(
        tx,
        listing.id,
        closed.map((o) => o.id),
      );
    }

    return { applied: true, order: paid };
  });
  t?.step("tx", "COMMIT");
  return result;
}

// ------------------------------------------------------------------ queries

export interface OrderListRow {
  order: OrderRow;
  listing: { commodityType: string; gradeQuality: string; location: string };
  party: string;
}

const listingCols = {
  commodityType: s.listings.commodityType,
  gradeQuality: s.listings.gradeQuality,
  location: s.listings.location,
};

export async function getBuyerOrders(
  db: Db,
  buyerProfileId: string,
  q: { status?: OrderStatus; page: number; pageSize: number },
): Promise<Page<OrderListRow>> {
  const where = and(
    eq(s.orders.buyerProfileId, buyerProfileId),
    q.status ? eq(s.orders.orderStatus, q.status) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({
        order: s.orders,
        listing: listingCols,
        farmName: s.farmerProfiles.farmName,
        fullName: s.farmerProfiles.fullName,
      })
      .from(s.orders)
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .innerJoin(s.farmerProfiles, eq(s.orders.farmerProfileId, s.farmerProfiles.id))
      .where(where)
      .orderBy(desc(s.orders.createdAt), desc(s.orders.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.orders)
      .where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      order: r.order,
      listing: r.listing,
      party: r.farmName || r.fullName,
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/**
 * Client rule: an order only exists once it is paid. A checkout the buyer has not paid for (or that
 * expired or was cancelled unpaid) is never shown to the seller as an order. An order whose payment
 * arrived after it expired is shown, because money was taken and the seller has to refund it.
 */
export const SELLER_VISIBLE_ORDER_STATUSES = ["PAID", "COMPLETED"] as const satisfies OrderStatus[];
const sellerVisible = () =>
  or(
    inArray(s.orders.orderStatus, [...SELLER_VISIBLE_ORDER_STATUSES]),
    sql`exists (select 1 from ${s.paymentAttempts} pa where pa.order_id = ${s.orders.id} and pa.status = 'SUCCEEDED')`,
  );

export async function getFarmerOrders(
  db: Db,
  farmerProfileId: string,
  q: { status?: OrderStatus; page: number; pageSize: number },
): Promise<Page<OrderListRow>> {
  const where = and(
    eq(s.orders.farmerProfileId, farmerProfileId),
    sellerVisible(),
    q.status ? eq(s.orders.orderStatus, q.status) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({
        order: s.orders,
        listing: listingCols,
        buyerName: s.buyerProfiles.fullName,
        buyerCompany: s.buyerProfiles.companyName,
      })
      .from(s.orders)
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
      .where(where)
      .orderBy(desc(s.orders.createdAt), desc(s.orders.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.orders)
      .where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      order: r.order,
      listing: r.listing,
      party: r.buyerCompany || r.buyerName,
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export interface OrderDetail {
  order: OrderRow;
  listing: { id: string; commodityType: string; gradeQuality: string; location: string };
  reservation: ReservationRow | null;
  events: { id: string; type: string; createdAt: Date; metadata: Record<string, unknown> | null }[];
  /** The other party's display name (seller for a buyer, buyer for a farmer). */
  counterparty: string;
  /** Buyer view only, and only once the order is paid (client decision). */
  sellerContact?: {
    name: string;
    phone: string;
    email: string;
    addressLine: string | null;
    city: string | null;
    state: string | null;
  } | null;
  /** Farmer view only: who to send the invoice to. Visible once the platform fee is paid. */
  buyerContact?: { name: string; company: string | null; phone: string; email: string } | null;
}

async function loadOrderDetail(
  db: Db,
  order: OrderRow,
  counterparty: string,
): Promise<OrderDetail> {
  const [listing] = await db
    .select({
      id: s.listings.id,
      commodityType: s.listings.commodityType,
      gradeQuality: s.listings.gradeQuality,
      location: s.listings.location,
    })
    .from(s.listings)
    .where(eq(s.listings.id, order.listingId));
  const [reservation] = await db
    .select()
    .from(s.inventoryReservations)
    .where(eq(s.inventoryReservations.orderId, order.id));
  const events = await db
    .select({
      id: s.orderEvents.id,
      type: s.orderEvents.type,
      createdAt: s.orderEvents.createdAt,
      metadata: s.orderEvents.metadata,
    })
    .from(s.orderEvents)
    .where(eq(s.orderEvents.orderId, order.id))
    .orderBy(asc(s.orderEvents.createdAt), asc(s.orderEvents.id));
  return { order, listing, reservation: reservation ?? null, events, counterparty };
}

/** Ownership-scoped: a buyer only ever sees their own orders. */
export async function getBuyerOrder(db: Db, buyerProfileId: string, orderId: string) {
  const [row] = await db
    .select({
      order: s.orders,
      farmName: s.farmerProfiles.farmName,
      fullName: s.farmerProfiles.fullName,
      phone: s.farmerProfiles.phone,
      email: s.users.email,
      addressLine: s.farmerProfiles.addressLine,
      city: s.farmerProfiles.city,
      state: s.farmerProfiles.state,
    })
    .from(s.orders)
    .innerJoin(s.farmerProfiles, eq(s.orders.farmerProfileId, s.farmerProfiles.id))
    .innerJoin(s.users, eq(s.farmerProfiles.userId, s.users.id))
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyerProfileId)));
  if (!row) return null;
  const name = row.farmName || row.fullName;
  const detail = await loadOrderDetail(db, row.order, name);
  // The seller's phone and address are released to the buyer only after payment succeeds.
  detail.sellerContact =
    row.order.paymentStatus === "SUCCEEDED"
      ? {
          name,
          phone: row.phone,
          email: row.email,
          addressLine: row.addressLine,
          city: row.city,
          state: row.state,
        }
      : null;
  return detail;
}

export async function getFarmerOrder(db: Db, farmerProfileId: string, orderId: string) {
  const [row] = await db
    .select({
      order: s.orders,
      name: s.buyerProfiles.fullName,
      company: s.buyerProfiles.companyName,
      phone: s.buyerProfiles.phone,
      email: s.users.email,
    })
    .from(s.orders)
    .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
    .innerJoin(s.users, eq(s.buyerProfiles.userId, s.users.id))
    .where(
      and(eq(s.orders.id, orderId), eq(s.orders.farmerProfileId, farmerProfileId), sellerVisible()),
    );
  if (!row) return null;
  const detail = await loadOrderDetail(db, row.order, row.company || row.name);
  // sellerVisible() already guarantees the platform fee was paid, so the buyer's contact is released.
  detail.buyerContact = {
    name: row.name,
    company: row.company,
    phone: row.phone,
    email: row.email,
  };
  return detail;
}

export async function getOrderCounts(
  db: Db,
  who: { buyerProfileId: string } | { farmerProfileId: string },
): Promise<Record<OrderStatus, number>> {
  const where =
    "buyerProfileId" in who
      ? eq(s.orders.buyerProfileId, who.buyerProfileId)
      : and(eq(s.orders.farmerProfileId, who.farmerProfileId), sellerVisible());
  const rows = await db
    .select({ status: s.orders.orderStatus, n: sql<number>`count(*)::int` })
    .from(s.orders)
    .where(where)
    .groupBy(s.orders.orderStatus);
  const counts: Record<OrderStatus, number> = {
    PENDING_PAYMENT: 0,
    PAID: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}
