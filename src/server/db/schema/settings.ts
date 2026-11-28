import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * Small admin-editable key/value settings (per-ton fees, subscription prices...). One row per key;
 * a missing row means "use the built-in default".
 */
export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
});

/**
 * A buyer's or transportation company's plan. Billing is handled by administrators for launch (no
 * automatic charging): an admin records how far a subscription is paid. A date in the future means
 * active; no row, or past dates, means the free / pay-per-ton plan.
 */
export const memberships = pgTable("memberships", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Founding member: the subscription is free until this date. Null = not a founding member. */
  foundingUntil: timestamp("founding_until", { withTimezone: true }),
  /** Paid subscription: active until this date. Set by an administrator. */
  subscribedUntil: timestamp("subscribed_until", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
});
