import { index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sampleStatus } from "./enums";
import { createdAt, id, updatedAt } from "./_shared";
import { listings } from "./listings";
import { farmerProfiles, users } from "./users";

/**
 * A Grainhub Sample Submission Kit. The code is printed on the bag label and encoded in the QR,
 * which resolves back to this row (and so to the farmer, listing, commodity and date).
 */
export const sampleSubmissions = pgTable(
  "sample_submissions",
  {
    id: id(),
    /** Printed + QR-encoded, e.g. GHS-7K4M2Q9X. */
    sampleCode: text("sample_code").notNull().unique(),
    farmerProfileId: uuid("farmer_profile_id")
      .notNull()
      .references(() => farmerProfiles.id, { onDelete: "restrict" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    commodityType: text("commodity_type").notNull(),
    status: sampleStatus("status").notNull().default("REQUESTED"),
    trackingNumber: text("tracking_number"),
    laboratory: text("laboratory"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    testedAt: timestamp("tested_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    // Results (entered by an administrator, reviewed before they go on the listing).
    resultKind: text("result_kind"),
    testWeight: numeric("test_weight", { precision: 6, scale: 2 }),
    moisturePct: numeric("moisture_pct", { precision: 5, scale: 2 }),
    proteinPct: numeric("protein_pct", { precision: 5, scale: 2 }),
    dockagePct: numeric("dockage_pct", { precision: 5, scale: 2 }),
    resultNote: text("result_note"),
    handledByUserId: uuid("handled_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sample_submissions_farmer_idx").on(t.farmerProfileId, t.createdAt),
    index("sample_submissions_status_idx").on(t.status, t.createdAt),
    index("sample_submissions_listing_idx").on(t.listingId),
  ],
);
