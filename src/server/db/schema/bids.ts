import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { bidStatus } from "./enums";
import { createdAt, id, money, updatedAt } from "./_shared";
import { listings } from "./listings";
import { transportCompanyProfiles } from "./users";

/**
 * Transportation quote only. Never a GrainHubb payable, payout, split or escrow record.
 * The company sets its own price (no mileage/weight formula). Every bid covers the WHOLE load; if a
 * buyer takes only part, buyer and carrier agree the adjusted cost directly (client decision).
 */
export const transportationBids = pgTable(
  "transportation_bids",
  {
    id: id(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    transportCompanyProfileId: uuid("transport_company_profile_id")
      .notNull()
      .references(() => transportCompanyProfiles.id, { onDelete: "restrict" }),
    quotedAmount: money("quoted_amount").notNull(),
    notes: text("notes"),
    status: bidStatus("status").notNull().default("ACTIVE"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    check("bids_amount_nonneg", sql`${t.quotedAmount} >= 0`),
    // One live (non-withdrawn) bid per company per listing; edit it instead of duplicating.
    uniqueIndex("bids_one_live_per_company_listing_uq")
      .on(t.listingId, t.transportCompanyProfileId)
      .where(sql`${t.status} <> 'WITHDRAWN'`),
    index("bids_listing_status_idx").on(t.listingId, t.status),
    index("bids_company_idx").on(t.transportCompanyProfileId),
  ],
);
