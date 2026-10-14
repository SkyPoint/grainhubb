import { check, index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { offerStatus } from "./enums";
import { createdAt, id, quantity, unitPrice } from "./_shared";
import { listings } from "./listings";
import { buyerProfiles } from "./users";

export const offers = pgTable(
  "offers",
  {
    id: id(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    buyerProfileId: uuid("buyer_profile_id")
      .notNull()
      .references(() => buyerProfiles.id, { onDelete: "restrict" }),
    proposedPricePerBushel: unitPrice("proposed_price_per_bushel").notNull(),
    requestedQuantity: quantity("requested_quantity").notNull(),
    status: offerStatus("status").notNull().default("PENDING"),
    createdAt: createdAt(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    check("offers_price_positive", sql`${t.proposedPricePerBushel} > 0`),
    check("offers_quantity_positive", sql`${t.requestedQuantity} > 0`),
    index("offers_listing_status_idx").on(t.listingId, t.status),
    index("offers_buyer_idx").on(t.buyerProfileId),
  ],
);
