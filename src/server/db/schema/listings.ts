import { boolean, check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { listingStatus } from "./enums";
import { createdAt, id, quantity, unitPrice, updatedAt } from "./_shared";
import { farmerProfiles } from "./users";

export const listings = pgTable(
  "listings",
  {
    id: id(),
    farmerProfileId: uuid("farmer_profile_id")
      .notNull()
      .references(() => farmerProfiles.id, { onDelete: "restrict" }),
    commodityType: text("commodity_type").notNull(),
    gradeQuality: text("grade_quality").notNull(),
    totalQuantity: quantity("total_quantity").notNull(),
    availableQuantity: quantity("available_quantity").notNull(),
    reservedQuantity: quantity("reserved_quantity").notNull().default("0"),
    soldQuantity: quantity("sold_quantity").notNull().default("0"),
    askingPricePerBushel: unitPrice("asking_price_per_bushel").notNull(),
    /** Seller-set minimum per purchase (null = none). The remaining stock can always be bought whole. */
    minPurchaseQuantity: quantity("min_purchase_quantity"),
    /** Seller cancelled the unpurchased portion: released stock no longer returns to available. */
    salesClosed: boolean("sales_closed").notNull().default(false),
    location: text("location").notNull(),
    pickupAvailability: text("pickup_availability").notNull(),
    notes: text("notes"),
    status: listingStatus("status").notNull().default("PENDING"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      "listings_total_positive",
      sql`${t.totalQuantity} > 0 or (${t.salesClosed} and ${t.totalQuantity} >= 0)`,
    ),
    check("listings_available_nonneg", sql`${t.availableQuantity} >= 0`),
    check("listings_reserved_nonneg", sql`${t.reservedQuantity} >= 0`),
    check("listings_sold_nonneg", sql`${t.soldQuantity} >= 0`),
    check("listings_price_positive", sql`${t.askingPricePerBushel} > 0`),
    check(
      "listings_min_purchase_valid",
      sql`${t.minPurchaseQuantity} is null or (${t.minPurchaseQuantity} > 0 and ${t.minPurchaseQuantity} <= ${t.totalQuantity})`,
    ),
    // Inventory invariant (SRS 12.3): total = available + reserved + sold
    check(
      "listings_inventory_balanced",
      sql`${t.totalQuantity} = ${t.availableQuantity} + ${t.reservedQuantity} + ${t.soldQuantity}`,
    ),
    index("listings_status_idx").on(t.status),
    index("listings_farmer_idx").on(t.farmerProfileId),
    index("listings_commodity_idx").on(t.commodityType),
    index("listings_marketplace_idx").on(t.status, t.createdAt),
  ],
);
