import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  boolean,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { moderationStatus, reportStatus, reportTargetType } from "./enums";
import { createdAt, id, updatedAt } from "./_shared";
import { reviews } from "./engagement";
import { users } from "./users";

/** Discussion board (account-only). Authors appear by display name, never by email. */
export const discussionPosts = pgTable(
  "discussion_posts",
  {
    id: id(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    status: moderationStatus("status").notNull().default("VISIBLE"),
    commentCount: integer("comment_count").notNull().default(0),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("discussion_posts_feed_idx").on(t.status, t.lastActivityAt)],
);

export const discussionComments = pgTable(
  "discussion_comments",
  {
    id: id(),
    postId: uuid("post_id")
      .notNull()
      .references(() => discussionPosts.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    status: moderationStatus("status").notNull().default("VISIBLE"),
    createdAt: createdAt(),
  },
  (t) => [index("discussion_comments_post_idx").on(t.postId, t.createdAt)],
);

/** One conversation per pair of users; (low, high) ordering keeps the pair unique. */
export const messageThreads = pgTable(
  "message_threads",
  {
    id: id(),
    userLowId: uuid("user_low_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userHighId: uuid("user_high_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("message_threads_pair_uq").on(t.userLowId, t.userHighId)],
);

export const directMessages = pgTable(
  "direct_messages",
  {
    id: id(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => messageThreads.id, { onDelete: "cascade" }),
    senderUserId: uuid("sender_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("direct_messages_thread_idx").on(t.threadId, t.createdAt)],
);

/** Reports on reviews, posts, comments and messages. Admin decides; the reporter is never shown. */
export const contentReports = pgTable(
  "content_reports",
  {
    id: id(),
    targetType: reportTargetType("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    /** For reviews: the review row, so an admin can open it. */
    reviewId: uuid("review_id").references(() => reviews.id, { onDelete: "cascade" }),
    reporterUserId: uuid("reporter_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    status: reportStatus("status").notNull().default("OPEN"),
    resolutionNote: text("resolution_note"),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("content_reports_status_idx").on(t.status, t.createdAt),
    // One open report per reporter per item.
    uniqueIndex("content_reports_one_open_uq")
      .on(t.targetType, t.targetId, t.reporterUserId)
      .where(sql`${t.status} = 'OPEN'`),
  ],
);

/** Admin-only outreach tracker: who we talked to, interest, follow-up. */
export const prospects = pgTable(
  "prospects",
  {
    id: id(),
    name: text("name").notNull(),
    organization: text("organization"),
    segment: text("segment").notNull(),
    phone: text("phone"),
    email: text("email"),
    interest: text("interest").notNull().default("UNKNOWN"),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    nextStep: text("next_step"),
    notes: text("notes"),
    done: boolean("done").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prospects_followup_idx").on(t.done, t.followUpAt)],
);
