import { bigint, integer, pgTable, varchar } from "drizzle-orm/pg-core";

/**
 * Backing table for rate-limiter-flexible's RateLimiterPostgres (column names are fixed by the
 * library). Managed here so it exists via migrations instead of being created lazily at runtime.
 */
export const rateLimits = pgTable("rate_limits", {
  key: varchar("key", { length: 255 }).primaryKey(),
  points: integer("points").notNull().default(0),
  expire: bigint("expire", { mode: "number" }),
});
