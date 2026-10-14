import { eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import {
  assertInventoryValid,
  commit,
  deriveListingStatus,
  InventoryError,
  release,
  releaseClosed,
  reserve,
  type Inventory,
} from "@/lib/domain/inventory";
import type { MaybeTracer } from "./trace";
import { toInventory, type ListingRow } from "./listings";

type Db = NodePgDatabase<Record<string, unknown>>;
/** Drizzle transaction handle (same query API as Db). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * LOCK ORDER RULE (prevents deadlocks): inside any inventory transaction the listing row is locked
 * FIRST, then offers / orders / reservations. Every function below assumes the caller already
 * holds the listing lock (see lockListing).
 */

/** SELECT ... FOR UPDATE on the listing: every other writer of this listing now waits for COMMIT. */
export async function lockListing(tx: Tx, listingId: string, t?: MaybeTracer): Promise<ListingRow> {
  t?.step("lock", "SELECT * FROM listings WHERE id = $1 FOR UPDATE", { listingId });
  const [row] = await tx
    .select()
    .from(s.listings)
    .where(eq(s.listings.id, listingId))
    .for("update");
  if (!row) throw new DomainError("NOT_FOUND", "Listing not found");
  t?.step("read", "Listing row locked and re-read (fresh, committed values)", {
    status: row.status,
    available: row.availableQuantity,
    reserved: row.reservedQuantity,
    sold: row.soldQuantity,
  });
  return row;
}

function mapInventoryError(err: unknown): never {
  if (err instanceof InventoryError) {
    const message =
      err.code === "INSUFFICIENT_QUANTITY"
        ? "Not enough bushels are available any more"
        : err.message;
    throw new DomainError(err.code, message);
  }
  throw err;
}

/**
 * Writes the new quantities and the derived listing status in ONE UPDATE, after re-validating
 * the invariant total = available + reserved + sold (the database CHECK is a second line of defence).
 */
async function writeInventory(
  tx: Tx,
  listing: ListingRow,
  next: Inventory,
  action: string,
  t?: MaybeTracer,
): Promise<ListingRow> {
  assertInventoryValid(next);
  const status = deriveListingStatus(listing.status, next, listing.salesClosed);
  t?.step("write", `UPDATE listings SET available/reserved/sold, status  -- ${action}`, {
    before: {
      available: listing.availableQuantity,
      reserved: listing.reservedQuantity,
      sold: listing.soldQuantity,
      status: listing.status,
    },
    after: { available: next.available, reserved: next.reserved, sold: next.sold, status },
  });
  const [row] = await tx
    .update(s.listings)
    .set({
      // total only changes when a reservation ends on a listing whose remainder was cancelled
      totalQuantity: next.total,
      availableQuantity: next.available,
      reservedQuantity: next.reserved,
      soldQuantity: next.sold,
      status,
    })
    .where(eq(s.listings.id, listing.id))
    .returning();
  return row;
}

/** available -> reserved. */
export async function reserveStock(
  tx: Tx,
  listing: ListingRow,
  quantity: string,
  t?: MaybeTracer,
): Promise<ListingRow> {
  try {
    return await writeInventory(
      tx,
      listing,
      reserve(toInventory(listing), quantity),
      `reserve ${quantity}`,
      t,
    );
  } catch (err) {
    return mapInventoryError(err);
  }
}

/** reserved -> sold (payment verified). */
export async function commitStock(
  tx: Tx,
  listing: ListingRow,
  quantity: string,
  t?: MaybeTracer,
): Promise<ListingRow> {
  try {
    return await writeInventory(
      tx,
      listing,
      commit(toInventory(listing), quantity),
      `commit ${quantity}`,
      t,
    );
  } catch (err) {
    return mapInventoryError(err);
  }
}

/**
 * reserved -> available (cancelled / expired / failed with no successful payment).
 * If the seller already cancelled the unpurchased portion, the bushels are NOT put back on sale:
 * the listing's total shrinks instead (client rule: only the unpurchased portion is cancelled).
 */
export async function releaseStock(
  tx: Tx,
  listing: ListingRow,
  quantity: string,
  t?: MaybeTracer,
): Promise<ListingRow> {
  try {
    return await writeInventory(
      tx,
      listing,
      listing.salesClosed
        ? releaseClosed(toInventory(listing), quantity)
        : release(toInventory(listing), quantity),
      listing.salesClosed
        ? `release ${quantity} (sales closed: total shrinks)`
        : `release ${quantity}`,
      t,
    );
  } catch (err) {
    return mapInventoryError(err);
  }
}

// ------------------------------------------------------------------ ledger reconciliation

export interface Reconciliation {
  listingId: string;
  total: string;
  available: string;
  reserved: string;
  sold: string;
  /** Sum of ACTIVE reservations (should equal listing.reserved). */
  ledgerReserved: string;
  /** Sum of COMMITTED reservations (should equal listing.sold). */
  ledgerSold: string;
  /** total = available + reserved + sold */
  balanced: boolean;
  /** listing.reserved == sum(ACTIVE reservations) */
  reservedMatchesLedger: boolean;
  /** listing.sold == sum(COMMITTED reservations) */
  soldMatchesLedger: boolean;
  ok: boolean;
}

/**
 * Double-entry style audit: the listing counters are a cached summary, the reservations table is
 * the ledger. If they ever disagree, stock was oversold or leaked. Used by tests and the lab.
 */
export async function reconcileListing(db: Db | Tx, listingId: string): Promise<Reconciliation> {
  const [listing] = await db.select().from(s.listings).where(eq(s.listings.id, listingId));
  if (!listing) throw new DomainError("NOT_FOUND", "Listing not found");

  const sums = await db
    .select({
      status: s.inventoryReservations.status,
      qty: sql<string>`coalesce(sum(${s.inventoryReservations.quantity}), 0)::text`,
    })
    .from(s.inventoryReservations)
    .where(eq(s.inventoryReservations.listingId, listingId))
    .groupBy(s.inventoryReservations.status);

  const sum = (status: string) => Number(sums.find((r) => r.status === status)?.qty ?? 0);
  const ledgerReserved = sum("ACTIVE");
  const ledgerSold = sum("COMMITTED");

  const balanced =
    Number(listing.totalQuantity) ===
    Number(listing.availableQuantity) +
      Number(listing.reservedQuantity) +
      Number(listing.soldQuantity);
  const reservedMatchesLedger = Number(listing.reservedQuantity) === ledgerReserved;
  const soldMatchesLedger = Number(listing.soldQuantity) === ledgerSold;

  return {
    listingId,
    total: listing.totalQuantity,
    available: listing.availableQuantity,
    reserved: listing.reservedQuantity,
    sold: listing.soldQuantity,
    ledgerReserved: ledgerReserved.toFixed(3),
    ledgerSold: ledgerSold.toFixed(3),
    balanced,
    reservedMatchesLedger,
    soldMatchesLedger,
    ok: balanced && reservedMatchesLedger && soldMatchesLedger,
  };
}
