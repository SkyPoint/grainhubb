import type { ListingStatus } from "../constants/enums";
import { dec, toQuantity, type DecimalInput } from "../money/decimal";

/** Quantities as decimal strings, exactly as stored in the database. */
export interface Inventory {
  total: string;
  available: string;
  reserved: string;
  sold: string;
}

export class InventoryError extends Error {
  constructor(
    public readonly code: "INSUFFICIENT_QUANTITY" | "INVALID_QUANTITY" | "INVARIANT_VIOLATION",
    message: string,
  ) {
    super(message);
    this.name = "InventoryError";
  }
}

/** SRS 12.3: Total = Available + Reserved + Sold, and no component below zero. */
export function assertInventoryValid(inv: Inventory): void {
  const parts = [inv.available, inv.reserved, inv.sold].map(dec);
  if (parts.some((p) => p.isNegative())) {
    throw new InventoryError("INVARIANT_VIOLATION", "Inventory component below zero");
  }
  if (!parts[0].plus(parts[1]).plus(parts[2]).eq(dec(inv.total))) {
    throw new InventoryError("INVARIANT_VIOLATION", "Total != available + reserved + sold");
  }
}

function assertPositive(qty: DecimalInput): void {
  if (!dec(qty).isFinite() || dec(qty).lte(0)) {
    throw new InventoryError("INVALID_QUANTITY", "Quantity must be greater than zero");
  }
}

/** available -> reserved. Fails safely (no partial change) when stock is insufficient. */
export function reserve(inv: Inventory, qty: DecimalInput): Inventory {
  assertPositive(qty);
  if (dec(qty).gt(inv.available)) {
    throw new InventoryError("INSUFFICIENT_QUANTITY", "Requested quantity exceeds available stock");
  }
  return {
    ...inv,
    available: toQuantity(dec(inv.available).minus(qty)),
    reserved: toQuantity(dec(inv.reserved).plus(qty)),
  };
}

/** reserved -> sold (payment verified). */
export function commit(inv: Inventory, qty: DecimalInput): Inventory {
  assertPositive(qty);
  if (dec(qty).gt(inv.reserved)) {
    throw new InventoryError("INVARIANT_VIOLATION", "Cannot commit more than is reserved");
  }
  return {
    ...inv,
    reserved: toQuantity(dec(inv.reserved).minus(qty)),
    sold: toQuantity(dec(inv.sold).plus(qty)),
  };
}

/** reserved -> available (failed, cancelled or expired reservation with no successful payment). */
export function release(inv: Inventory, qty: DecimalInput): Inventory {
  assertPositive(qty);
  if (dec(qty).gt(inv.reserved)) {
    throw new InventoryError("INVARIANT_VIOLATION", "Cannot release more than is reserved");
  }
  return {
    ...inv,
    reserved: toQuantity(dec(inv.reserved).minus(qty)),
    available: toQuantity(dec(inv.available).plus(qty)),
  };
}

/**
 * reserved -> removed from the listing (a reservation ended on a listing whose unpurchased portion
 * was cancelled by the seller). The stock is NOT returned to available: the total shrinks instead,
 * so total = available + reserved + sold still holds.
 */
export function releaseClosed(inv: Inventory, qty: DecimalInput): Inventory {
  assertPositive(qty);
  if (dec(qty).gt(inv.reserved)) {
    throw new InventoryError("INVARIANT_VIOLATION", "Cannot release more than is reserved");
  }
  return {
    ...inv,
    reserved: toQuantity(dec(inv.reserved).minus(qty)),
    total: toQuantity(dec(inv.total).minus(qty)),
  };
}

/**
 * Status derived from quantities (SRS 15.3). Cancelled and Pending are explicit states and are
 * preserved; stock-driven states are recomputed.
 */
export function deriveListingStatus(
  current: ListingStatus,
  inv: Inventory,
  salesClosed = false,
): ListingStatus {
  if (current === "CANCELLED" || current === "PENDING") return current;
  const available = dec(inv.available);
  const reserved = dec(inv.reserved);
  const sold = dec(inv.sold);
  // The seller cancelled the unpurchased portion: once nothing is left in play the listing is final.
  if (salesClosed && available.isZero() && reserved.isZero())
    return sold.gt(0) ? "SOLD" : "CANCELLED";
  if (available.isZero() && reserved.isZero() && sold.gt(0)) return "SOLD";
  if (sold.gt(0)) return "PARTIALLY_SOLD";
  return "ACTIVE";
}

/** A listing can be bought from / bid on only while ACTIVE or PARTIALLY_SOLD with stock left. */
export function isOpenForSale(status: ListingStatus, inv: Inventory): boolean {
  return (status === "ACTIVE" || status === "PARTIALLY_SOLD") && dec(inv.available).gt(0);
}
