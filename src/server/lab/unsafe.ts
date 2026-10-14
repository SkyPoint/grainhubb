import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { validatePurchase } from "@/lib/domain/rules";
import { toQuantity, toUnitPrice } from "@/lib/money/decimal";
import { createReservedOrder, type PurchaseOptions } from "../services/orders";
import { toInventory } from "../services/listings";
import type { MaybeTracer } from "../services/trace";

type Db = NodePgDatabase<Record<string, unknown>>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * !!! TEACHING CODE - NEVER USED BY THE REAL APPLICATION !!!
 *
 * This is the classic "read, check, then write" bug. It is identical to directPurchase() except
 * for ONE thing: it reads the listing WITHOUT `FOR UPDATE`. Under concurrency, many buyers read
 * the same stale quantity, all pass the check, and all write absolute values computed from that
 * stale read ("lost update"). Orders pile up but the listing counters only reflect one of them:
 * the stock is oversold. The Inventory Lab's reconciliation report exposes exactly this.
 *
 * `delayMs` widens the race window to make the bug reproducible on a fast local database.
 */
export async function unsafePurchase(
  db: Db,
  buyer: { profileId: string; userId: string },
  listingId: string,
  quantity: number,
  opts: PurchaseOptions,
  delayMs: number,
  t?: MaybeTracer,
) {
  const qty = toQuantity(quantity);
  t?.step("tx", "BEGIN (UNSAFE mode)");
  const result = await db.transaction(async (tx) => {
    t?.step("read", "SELECT * FROM listings WHERE id = $1   <-- NO LOCK");
    const [listing] = await tx.select().from(s.listings).where(eq(s.listings.id, listingId));
    if (!listing) throw new DomainError("NOT_FOUND", "Listing not found");
    t?.step("read", "Read (possibly STALE) values", {
      available: listing.availableQuantity,
      reserved: listing.reservedQuantity,
    });

    const check = validatePurchase({ status: listing.status, ...toInventory(listing) }, qty);
    if (!check.ok) throw new DomainError(check.code, check.message);
    t?.step("rule", "Check passes using the stale read");

    if (delayMs > 0) {
      t?.step(
        "rule",
        `...${delayMs}ms pass (slow network / busy CPU) while other buyers read the same row`,
      );
      await sleep(delayMs);
    }

    return createReservedOrder(
      tx,
      listing, // stale row: absolute values are computed from it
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
  t?.step("tx", "COMMIT (UNSAFE) - overwrote whatever the other buyers wrote");
  return result;
}
