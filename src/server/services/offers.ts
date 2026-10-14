import { and, desc, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { validateOffer, validatePurchase, type RuleResult } from "@/lib/domain/rules";
import { toQuantity, toUnitPrice } from "@/lib/money/decimal";
import type { OfferStatus } from "@/lib/constants/enums";
import { offerDecided, offerReceived } from "./events";
import { lockListing } from "./inventory";
import { toInventory, type Page } from "./listings";
import { createReservedOrder, type OrderRow, type PurchaseOptions } from "./orders";
import type { MaybeTracer } from "./trace";

type Db = NodePgDatabase<Record<string, unknown>>;
export type OfferRow = typeof s.offers.$inferSelect;

function assertRule(result: RuleResult): void {
  if (!result.ok) throw new DomainError(result.code, result.message);
}

// ------------------------------------------------------------------ buyer commands

/**
 * Submitting an offer does NOT reserve anything: it is only a proposal. Stock is reserved when (and
 * only when) the farmer accepts. Offers never expire; a buyer may submit several offers on one listing
 * and withdraw any of them at any time before it is accepted. Counteroffers do not exist.
 */
export async function submitOffer(
  db: Db,
  buyerProfileId: string,
  listingId: string,
  input: { pricePerBushel: number; quantity: number },
  t?: MaybeTracer,
): Promise<OfferRow> {
  t?.step("tx", "BEGIN");
  const offer = await db.transaction(async (tx) => {
    t?.step("lock", "SELECT listing FOR SHARE (blocks a concurrent cancel while we validate)");
    const [listing] = await tx
      .select()
      .from(s.listings)
      .where(eq(s.listings.id, listingId))
      .for("share");
    if (!listing) throw new DomainError("NOT_FOUND", "Listing not found");

    assertRule(
      validateOffer(
        {
          status: listing.status,
          askingPricePerBushel: listing.askingPricePerBushel,
          minPurchaseQuantity: listing.minPurchaseQuantity,
          ...toInventory(listing),
        },
        input.pricePerBushel,
        input.quantity,
      ),
    );

    t?.step("write", "INSERT offers (PENDING) - no inventory touched");
    const [row] = await tx
      .insert(s.offers)
      .values({
        listingId,
        buyerProfileId,
        proposedPricePerBushel: toUnitPrice(input.pricePerBushel),
        requestedQuantity: toQuantity(input.quantity),
      })
      .returning();
    await offerReceived(tx, row);
    return row;
  });
  t?.step("tx", "COMMIT");
  return offer;
}

export async function cancelOffer(
  db: Db,
  buyerProfileId: string,
  offerId: string,
): Promise<OfferRow> {
  return db.transaction(async (tx) => {
    const [offer] = await tx
      .select()
      .from(s.offers)
      .where(and(eq(s.offers.id, offerId), eq(s.offers.buyerProfileId, buyerProfileId)))
      .for("update");
    if (!offer) throw new DomainError("NOT_FOUND", "Offer not found");
    if (offer.status !== "PENDING") {
      throw new DomainError(
        "OFFER_NOT_PENDING",
        offer.status === "ACCEPTED"
          ? "This offer was accepted. Cancel the order instead."
          : "This offer can no longer be cancelled",
      );
    }
    const [updated] = await tx
      .update(s.offers)
      .set({ status: "CANCELLED", respondedAt: new Date() })
      .where(eq(s.offers.id, offerId))
      .returning();
    return updated;
  });
}

// ------------------------------------------------------------------ farmer decision

export type OfferDecision = "ACCEPT" | "DECLINE";

/**
 * Farmer accepts or declines. Accepting re-checks stock under the listing lock and reserves it
 * atomically. If the stock is gone the call fails safely: nothing is written and the offer stays
 * PENDING (the farmer may decline it). Two simultaneous accepts: the second sees the offer is no
 * longer PENDING and fails with OFFER_ALREADY_HANDLED.
 */
export async function respondToOffer(
  db: Db,
  farmer: { profileId: string; userId: string },
  offerId: string,
  decision: OfferDecision,
  opts: PurchaseOptions,
  t?: MaybeTracer,
): Promise<{ offer: OfferRow; order: OrderRow | null }> {
  // Unlocked peek only to learn which listing to lock first (lock-order rule: listing -> offer).
  const [probe] = await db
    .select({ listingId: s.offers.listingId, owner: s.listings.farmerProfileId })
    .from(s.offers)
    .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id))
    .where(eq(s.offers.id, offerId));
  if (!probe || probe.owner !== farmer.profileId)
    throw new DomainError("NOT_FOUND", "Offer not found");

  t?.step("tx", "BEGIN");
  const result = await db.transaction(async (tx) => {
    const listing = await lockListing(tx, probe.listingId, t);

    t?.step("lock", "SELECT offer FOR UPDATE");
    const [offer] = await tx.select().from(s.offers).where(eq(s.offers.id, offerId)).for("update");
    if (offer.status !== "PENDING") {
      throw new DomainError("OFFER_ALREADY_HANDLED", "This offer has already been handled");
    }

    if (decision === "DECLINE") {
      t?.step("write", "UPDATE offers SET status = DECLINED  -- no inventory reserved");
      const [declined] = await tx
        .update(s.offers)
        .set({ status: "DECLINED", respondedAt: new Date() })
        .where(eq(s.offers.id, offerId))
        .returning();
      await offerDecided(tx, declined, null);
      return { offer: declined, order: null };
    }

    const check = validatePurchase(
      { status: listing.status, ...toInventory(listing) },
      offer.requestedQuantity,
    );
    t?.step("rule", "Re-check requested quantity against the locked listing", {
      requested: offer.requestedQuantity,
      available: listing.availableQuantity,
      ok: check.ok,
    });
    assertRule(check); // throws BEFORE any write: failing safely, offer stays PENDING

    const [buyer] = await tx
      .select({ userId: s.buyerProfiles.userId })
      .from(s.buyerProfiles)
      .where(eq(s.buyerProfiles.id, offer.buyerProfileId));

    const { order } = await createReservedOrder(
      tx,
      listing,
      {
        buyerProfileId: offer.buyerProfileId,
        buyerUserId: buyer?.userId ?? null,
        quantity: offer.requestedQuantity,
        pricePerBushel: offer.proposedPricePerBushel,
        offerId: offer.id,
      },
      { ...opts, reservationMinutes: opts.offerReservationMinutes ?? opts.reservationMinutes },
      t,
    );

    t?.step("write", "UPDATE offers SET status = ACCEPTED");
    const [accepted] = await tx
      .update(s.offers)
      .set({ status: "ACCEPTED", respondedAt: new Date() })
      .where(eq(s.offers.id, offerId))
      .returning();
    await offerDecided(tx, accepted, order);
    return { offer: accepted, order };
  });
  t?.step("tx", "COMMIT");
  return result;
}

// ------------------------------------------------------------------ queries

export interface OfferListRow {
  offer: OfferRow;
  listing: {
    id: string;
    commodityType: string;
    gradeQuality: string;
    askingPricePerBushel: string;
    availableQuantity: string;
  };
  /** Buyer display name (farmer view) or seller (buyer view). */
  party: string;
  /** The order created when this offer was accepted, if any. */
  orderId: string | null;
}

const listingCols = {
  id: s.listings.id,
  commodityType: s.listings.commodityType,
  gradeQuality: s.listings.gradeQuality,
  askingPricePerBushel: s.listings.askingPricePerBushel,
  availableQuantity: s.listings.availableQuantity,
};

export async function getBuyerOffers(
  db: Db,
  buyerProfileId: string,
  q: { status?: OfferStatus; page: number; pageSize: number },
): Promise<Page<OfferListRow>> {
  const where = and(
    eq(s.offers.buyerProfileId, buyerProfileId),
    q.status ? eq(s.offers.status, q.status) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({
        offer: s.offers,
        listing: listingCols,
        farmName: s.farmerProfiles.farmName,
        fullName: s.farmerProfiles.fullName,
        orderId: s.orders.id,
      })
      .from(s.offers)
      .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id))
      .innerJoin(s.farmerProfiles, eq(s.listings.farmerProfileId, s.farmerProfiles.id))
      .leftJoin(s.orders, eq(s.orders.offerId, s.offers.id))
      .where(where)
      .orderBy(desc(s.offers.createdAt), desc(s.offers.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.offers)
      .where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      offer: r.offer,
      listing: r.listing,
      party: r.farmName || r.fullName,
      orderId: r.orderId,
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getFarmerOffers(
  db: Db,
  farmerProfileId: string,
  q: { status?: OfferStatus; listingId?: string; page: number; pageSize: number },
): Promise<Page<OfferListRow>> {
  const where = and(
    eq(s.listings.farmerProfileId, farmerProfileId),
    q.status ? eq(s.offers.status, q.status) : undefined,
    q.listingId ? eq(s.offers.listingId, q.listingId) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({
        offer: s.offers,
        listing: listingCols,
        buyerName: s.buyerProfiles.fullName,
        buyerCompany: s.buyerProfiles.companyName,
        orderId: s.orders.id,
      })
      .from(s.offers)
      .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id))
      .innerJoin(s.buyerProfiles, eq(s.offers.buyerProfileId, s.buyerProfiles.id))
      .leftJoin(s.orders, eq(s.orders.offerId, s.offers.id))
      .where(where)
      .orderBy(desc(s.offers.createdAt), desc(s.offers.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.offers)
      .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id))
      .where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      offer: r.offer,
      listing: r.listing,
      party: r.buyerCompany || r.buyerName,
      orderId: r.orderId,
    })),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getOfferCounts(
  db: Db,
  who: { buyerProfileId: string } | { farmerProfileId: string },
): Promise<Record<OfferStatus, number>> {
  const base = db
    .select({ status: s.offers.status, n: sql<number>`count(*)::int` })
    .from(s.offers)
    .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id));
  const rows = await base
    .where(
      "buyerProfileId" in who
        ? eq(s.offers.buyerProfileId, who.buyerProfileId)
        : eq(s.listings.farmerProfileId, who.farmerProfileId),
    )
    .groupBy(s.offers.status);
  const counts: Record<OfferStatus, number> = {
    PENDING: 0,
    ACCEPTED: 0,
    DECLINED: 0,
    EXPIRED: 0,
    CANCELLED: 0,
  };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}
