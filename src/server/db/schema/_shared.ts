import { numeric, timestamp, uuid } from "drizzle-orm/pg-core";

export const id = () => uuid("id").primaryKey().defaultRandom();
export const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Money: fixed-precision, never floating point. */
export const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
/** Price per bushel keeps 4 decimals (e.g. 5.2875). */
export const unitPrice = (name: string) => numeric(name, { precision: 12, scale: 4 });
/** Grain quantity in bushels, 3 decimals. */
export const quantity = (name: string) => numeric(name, { precision: 14, scale: 3 });
