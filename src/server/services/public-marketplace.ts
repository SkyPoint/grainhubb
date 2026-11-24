import { and, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";

type Db = NodePgDatabase<Record<string, unknown>>;

/**
 * Public-safe view of the marketplace for the marketing homepage. Only commodity, grade, available
 * bushels and the asking price are exposed for individual listings; everything else (seller,
 * location, bids, offers) stays private. Counts are aggregates.
 */
export interface PublicListing {
  id: string;
  commodity: string;
  grade: string;
  availableBushels: string;
  pricePerBushel: string;
}

export interface MarketplaceSnapshot {
  /** Newest open listings, at most `limit`. */
  listings: PublicListing[];
  openListings: number;
  /** Totals across all open listings. */
  inventory: { available: string; reserved: string; sold: string };
  /** Active transportation company accounts. */
  carriers: number;
  /** Live freight bids on paid loads waiting for a carrier choice. */
  openBids: number;
}

const OPEN_STATUSES = ["ACTIVE", "PARTIALLY_SOLD"] as const;

/** Same rule the marketplace uses: ACTIVE / PARTIALLY_SOLD with stock left to buy. */
const isOpen = and(
  inArray(s.listings.status, [...OPEN_STATUSES]),
  gt(s.listings.availableQuantity, "0"),
);

export async function getMarketplaceSnapshot(db: Db, limit = 3): Promise<MarketplaceSnapshot> {
  const [listings, totals, carriers, bids] = await Promise.all([
    db
      .select({
        id: s.listings.id,
        commodity: s.listings.commodityType,
        grade: s.listings.gradeQuality,
        availableBushels: s.listings.availableQuantity,
        pricePerBushel: s.listings.askingPricePerBushel,
      })
      .from(s.listings)
      .where(isOpen)
      .orderBy(desc(s.listings.createdAt))
      .limit(limit),
    db
      .select({
        n: count(),
        available: sql<string>`coalesce(sum(${s.listings.availableQuantity}) filter (where ${s.listings.quantityUnit} = 'BUSHEL'), 0)::text`,
        reserved: sql<string>`coalesce(sum(${s.listings.reservedQuantity}) filter (where ${s.listings.quantityUnit} = 'BUSHEL'), 0)::text`,
        sold: sql<string>`coalesce(sum(${s.listings.soldQuantity}) filter (where ${s.listings.quantityUnit} = 'BUSHEL'), 0)::text`,
      })
      .from(s.listings)
      .where(isOpen),
    db
      .select({ n: count() })
      .from(s.transportCompanyProfiles)
      .innerJoin(s.users, eq(s.users.id, s.transportCompanyProfiles.userId))
      .where(eq(s.users.status, "ACTIVE")),
    db
      .select({ n: count() })
      .from(s.transportationBids)
      .where(eq(s.transportationBids.status, "ACTIVE")),
  ]);

  const t = totals[0];
  return {
    listings,
    openListings: t?.n ?? 0,
    inventory: {
      available: t?.available ?? "0",
      reserved: t?.reserved ?? "0",
      sold: t?.sold ?? "0",
    },
    carriers: carriers[0]?.n ?? 0,
    openBids: bids[0]?.n ?? 0,
  };
}
