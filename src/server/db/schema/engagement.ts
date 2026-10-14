import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { emailStatus, moderationStatus, reviewTargetType } from "./enums";
import { createdAt, id } from "./_shared";
import { orders } from "./orders";
import { buyerProfiles, users } from "./users";

export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    buyerProfileId: uuid("buyer_profile_id")
      .notNull()
      .references(() => buyerProfiles.id, { onDelete: "restrict" }),
    targetType: reviewTargetType("target_type").notNull(),
    /** farmer_profiles.id or transport_company_profiles.id depending on targetType. */
    targetId: uuid("target_id").notNull(),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    moderationStatus: moderationStatus("moderation_status").notNull().default("VISIBLE"),
    createdAt: createdAt(),
  },
  (t) => [
    check("reviews_rating_range", sql`${t.rating} between 1 and 5`),
    // One review per reviewed party per completed transaction (SRS 12.11).
    uniqueIndex("reviews_one_per_party_uq").on(
      t.orderId,
      t.buyerProfileId,
      t.targetType,
      t.targetId,
    ),
    index("reviews_target_idx").on(t.targetType, t.targetId, t.moderationStatus),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    relatedEntityType: text("related_entity_type"),
    relatedEntityId: uuid("related_entity_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt)],
);

/** Emails are queued in the same transaction as the business event and sent by a cron worker. */
export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: id(),
    toEmail: text("to_email").notNull(),
    template: text("template").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: emailStatus("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    relatedEntityType: text("related_entity_type"),
    relatedEntityId: uuid("related_entity_id"),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [index("email_outbox_due_idx").on(t.status, t.nextAttemptAt)],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    /** Safe metadata only: never passwords, tokens or payment secrets. */
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_events_entity_idx").on(t.entityType, t.entityId),
    index("audit_events_actor_idx").on(t.actorUserId, t.createdAt),
  ],
);
