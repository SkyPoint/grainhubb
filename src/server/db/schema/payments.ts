import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { paymentStatus } from "./enums";
import { createdAt, id, money, updatedAt } from "./_shared";
import { orders } from "./orders";

/** Commodity checkout attempts only. Amount never includes a transportation charge. */
export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    providerReference: text("provider_reference"),
    amount: money("amount").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: paymentStatus("status").notNull().default("PENDING"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("payment_attempts_amount_positive", sql`${t.amount} > 0`),
    index("payment_attempts_order_idx").on(t.orderId),
    uniqueIndex("payment_attempts_provider_ref_uq")
      .on(t.provider, t.providerReference)
      .where(sql`${t.providerReference} is not null`),
  ],
);

/** Raw provider callbacks. Unique provider event id gives idempotent webhook processing. */
export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    receivedAt: createdAt(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    error: text("error"),
    /** An admin has dealt with this problem event (e.g. refunded the buyer). */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: text("resolution_note"),
  },
  (t) => [uniqueIndex("payment_webhook_events_event_uq").on(t.provider, t.providerEventId)],
);
