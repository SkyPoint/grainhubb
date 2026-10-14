import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { bidPlaced } from "./events";
import { canBidOnListing, canModifyBid, canWithdrawBid, type RuleResult } from "@/lib/domain/rules";
import { toMoney } from "@/lib/money/decimal";
import type { BidStatus, ListingStatus } from "@/lib/constants/enums";
import type { BidFormInput, MyBidsQuery } from "@/features/bids/schemas";
import { toInventory, type Page } from "./listings";
import { getRatingSummaries, type RatingSummary } from "./reviews";

type Db = NodePgDatabase<Record<string, unknown>>;
export type BidRow = typeof s.transportationBids.$inferSelect;

function assertRule(result: RuleResult): void {
  if (!result.ok) throw new DomainError(result.code, result.message);
}

const isUniqueViolation = (err: unknown) =>
  (err as { cause?: { code?: string }; code?: string }).cause?.code === "23505";

// ------------------------------------------------------------------ commands (transport company)

/** One live bid per company per listing; a withdrawn bid can be replaced by a new one. */
export async function placeBid(
  db: Db,
  companyProfileId: string,
  listingId: string,
  input: BidFormInput,
): Promise<BidRow> {
  try {
    return await db.transaction(async (tx) => {
      // FOR SHARE blocks a concurrent cancel/sale (which take FOR UPDATE) while we validate.
      const [listing] = await tx
        .select()
        .from(s.listings)
        .where(eq(s.listings.id, listingId))
        .for("share");
      if (!listing) throw new DomainError("NOT_FOUND", "Listing not found");
      assertRule(canBidOnListing({ status: listing.status, ...toInventory(listing) }));

      const [bid] = await tx
        .insert(s.transportationBids)
        .values({
          listingId,
          transportCompanyProfileId: companyProfileId,
          quotedAmount: toMoney(input.quotedAmount),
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
        "You already have an active bid on this listing. Edit it instead.",
      );
    }
    throw err;
  }
}

export async function updateBid(
  db: Db,
  companyProfileId: string,
  bidId: string,
  input: BidFormInput,
): Promise<BidRow> {
  return db.transaction(async (tx) => {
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

    const [listing] = await tx
      .select()
      .from(s.listings)
      .where(eq(s.listings.id, bid.listingId))
      .for("share");
    assertRule(canModifyBid(bid, { status: listing.status, ...toInventory(listing) }));

    const [updated] = await tx
      .update(s.transportationBids)
      .set({
        quotedAmount: toMoney(input.quotedAmount),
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
    assertRule(canWithdrawBid(bid));

    const [updated] = await tx
      .update(s.transportationBids)
      .set({ status: "WITHDRAWN", withdrawnAt: new Date() })
      .where(eq(s.transportationBids.id, bidId))
      .returning();
    return updated;
  });
}

// ------------------------------------------------------------------ queries

/** The company's live (non-withdrawn) bid on a listing, if any. */
export async function getLiveBid(
  db: Db,
  companyProfileId: string,
  listingId: string,
): Promise<BidRow | null> {
  const [row] = await db
    .select()
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.listingId, listingId),
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
        inArray(s.transportationBids.status, ["ACTIVE", "SELECTED"]),
      ),
    );
  return row ?? null;
}

export interface MyBidRow {
  bid: BidRow;
  listing: {
    id: string;
    commodityType: string;
    gradeQuality: string;
    location: string;
    status: ListingStatus;
    totalQuantity: string;
  };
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
      .select({
        bid: s.transportationBids,
        listing: {
          id: s.listings.id,
          commodityType: s.listings.commodityType,
          gradeQuality: s.listings.gradeQuality,
          location: s.listings.location,
          status: s.listings.status,
          totalQuantity: s.listings.totalQuantity,
        },
      })
      .from(s.transportationBids)
      .innerJoin(s.listings, eq(s.transportationBids.listingId, s.listings.id))
      .where(where)
      .orderBy(desc(s.transportationBids.updatedAt), desc(s.transportationBids.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.transportationBids)
      .where(where),
  ]);
  return { rows, total: count.n, page: q.page, pageSize: q.pageSize };
}

/** Ownership-scoped single bid with its listing (listing shown even if no longer open). */
export async function getMyBid(
  db: Db,
  companyProfileId: string,
  bidId: string,
): Promise<MyBidRow | null> {
  const [row] = await db
    .select({
      bid: s.transportationBids,
      listing: {
        id: s.listings.id,
        commodityType: s.listings.commodityType,
        gradeQuality: s.listings.gradeQuality,
        location: s.listings.location,
        status: s.listings.status,
        totalQuantity: s.listings.totalQuantity,
      },
    })
    .from(s.transportationBids)
    .innerJoin(s.listings, eq(s.transportationBids.listingId, s.listings.id))
    .where(
      and(
        eq(s.transportationBids.id, bidId),
        eq(s.transportationBids.transportCompanyProfileId, companyProfileId),
      ),
    );
  return row ?? null;
}

export interface PublicBid {
  id: string;
  companyName: string;
  quotedAmount: string;
  notes: string | null;
  status: BidStatus;
  updatedAt: Date;
  /** Verified-review summary of the company (visible reviews only). */
  rating: RatingSummary;
}

/**
 * Bids that buyers and the listing's farmer may see. Exposes the company NAME only: phone and other
 * contact details are revealed to a buyer only after selection, and buyer data is never revealed
 * to a company before it is selected.
 */
export async function getPublicBidsForListing(db: Db, listingId: string): Promise<PublicBid[]> {
  const rows = await db
    .select({
      id: s.transportationBids.id,
      companyId: s.transportCompanyProfiles.id,
      companyName: s.transportCompanyProfiles.companyName,
      quotedAmount: s.transportationBids.quotedAmount,
      notes: s.transportationBids.notes,
      status: s.transportationBids.status,
      updatedAt: s.transportationBids.updatedAt,
    })
    .from(s.transportationBids)
    .innerJoin(
      s.transportCompanyProfiles,
      eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
    )
    .where(
      and(
        eq(s.transportationBids.listingId, listingId),
        inArray(s.transportationBids.status, ["ACTIVE", "SELECTED"]),
      ),
    )
    .orderBy(s.transportationBids.quotedAmount, s.transportationBids.createdAt);
  const ratings = await getRatingSummaries(
    db,
    "TRANSPORT_COMPANY",
    rows.map((r) => r.companyId),
  );
  return rows.map(({ companyId, ...r }) => ({
    ...r,
    rating: ratings.get(companyId) ?? { average: null, count: 0 },
  }));
}

/** How many companies have a live bid on the listing (competitor amounts are not exposed). */
export async function countLiveBids(db: Db, listingId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.transportationBids)
    .where(
      and(
        eq(s.transportationBids.listingId, listingId),
        inArray(s.transportationBids.status, ["ACTIVE", "SELECTED"]),
      ),
    );
  return row.n;
}

export async function getTransportBidCounts(
  db: Db,
  companyProfileId: string,
): Promise<Record<BidStatus, number>> {
  const rows = await db
    .select({ status: s.transportationBids.status, n: sql<number>`count(*)::int` })
    .from(s.transportationBids)
    .where(eq(s.transportationBids.transportCompanyProfileId, companyProfileId))
    .groupBy(s.transportationBids.status);
  const counts: Record<BidStatus, number> = { ACTIVE: 0, SELECTED: 0, WITHDRAWN: 0 };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}
