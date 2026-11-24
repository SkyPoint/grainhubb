import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { bidStatus, pricingMethod } from "./enums";
import { createdAt, id, money, unitPrice, updatedAt } from "./_shared";
import { listings } from "./listings";
import { orders } from "./orders";
import { transportCompanyProfiles } from "./users";

/**
 * Transportation quote only. Never a GrainHubb payable, payout, split or escrow record.
 * The company sets its own price (no mileage/weight formula). Client rule: carriers bid on a PAID
 * order once the buyer has said where it is going, so a quote covers exactly the bushels bought,
 * from the seller's pickup to the buyer's destination.
 */
export const transportationBids = pgTable(
  "transportation_bids",
  {
    id: id(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    /** The load being quoted. Null only on listing-level quotes made before migration 0007. */
    orderId: uuid("order_id").references((): AnyPgColumn => orders.id, { onDelete: "restrict" }),
    transportCompanyProfileId: uuid("transport_company_profile_id")
      .notNull()
      .references(() => transportCompanyProfiles.id, { onDelete: "restrict" }),
    /** Total quote. For per-unit methods this is rate x the load's quantity, computed on the server. */
    quotedAmount: money("quoted_amount").notNull(),
    pricingMethod: pricingMethod("pricing_method").notNull().default("FLAT"),
    /** The carrier's rate under pricingMethod (null on legacy rows = flat). */
    rate: unitPrice("rate"),
    notes: text("notes"),
    status: bidStatus("status").notNull().default("ACTIVE"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    check("bids_amount_nonneg", sql`${t.quotedAmount} >= 0`),
    // One live (non-withdrawn) bid per company per load; edit it instead of duplicating.
    uniqueIndex("bids_one_live_per_company_order_uq")
      .on(t.orderId, t.transportCompanyProfileId)
      .where(sql`${t.status} <> 'WITHDRAWN'`),
    index("bids_order_status_idx").on(t.orderId, t.status),
    index("bids_listing_status_idx").on(t.listingId, t.status),
    index("bids_company_idx").on(t.transportCompanyProfileId),
  ],
);
