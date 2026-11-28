import { membershipState } from "@/lib/domain/pricing";
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import type {
  AccountStatus,
  ListingStatus,
  SpecStatus,
  ModerationStatus,
  UserRole,
} from "@/lib/constants/enums";
import { settlementStage, type SettlementStage } from "@/lib/domain/settlement";
import { recordAudit } from "./audit";
import { adminActed } from "./events";
import { notify } from "./notifications";
import { cancelListing, type CancelKind } from "./listings";
import { adminCancelOrder } from "./orders";
import type { PaymentProvider } from "../integrations/payment/types";

type Db = NodePgDatabase<Record<string, unknown>>;

export interface PageResult<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 20;
const offsetOf = (page: number) => (Math.max(1, page) - 1) * PAGE_SIZE;
const like = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

// ------------------------------------------------------------------ overview

export interface AdminStats {
  users: number;
  suspendedUsers: number;
  activeListings: number;
  openOffers: number;
  orders: number;
  paidOrders: number;
  hiddenReviews: number;
  refundsNeeded: number;
  failedEmails: number;
}

export async function getAdminStats(db: Db): Promise<AdminStats> {
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const [
    users,
    suspendedUsers,
    activeListings,
    openOffers,
    orders,
    paidOrders,
    hiddenReviews,
    refundsNeeded,
    failedEmails,
  ] = await Promise.all([
    n(db.select({ n: count() }).from(s.users)),
    n(db.select({ n: count() }).from(s.users).where(eq(s.users.status, "SUSPENDED"))),
    n(
      db
        .select({ n: count() })
        .from(s.listings)
        .where(sql`${s.listings.status} in ('ACTIVE','PARTIALLY_SOLD')`),
    ),
    n(db.select({ n: count() }).from(s.offers).where(eq(s.offers.status, "PENDING"))),
    n(db.select({ n: count() }).from(s.orders)),
    n(db.select({ n: count() }).from(s.orders).where(eq(s.orders.orderStatus, "PAID"))),
    n(
      db
        .select({ n: count() })
        .from(s.reviews)
        .where(sql`${s.reviews.moderationStatus} <> 'VISIBLE'`),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.paymentWebhookEvents)
        .where(
          and(
            sql`${s.paymentWebhookEvents.error} like 'REFUND_REQUIRED%'`,
            isNull(s.paymentWebhookEvents.resolvedAt),
          ),
        ),
    ),
    n(db.select({ n: count() }).from(s.emailOutbox).where(eq(s.emailOutbox.status, "FAILED"))),
  ]);
  return {
    users,
    suspendedUsers,
    activeListings,
    openOffers,
    orders,
    paidOrders,
    hiddenReviews,
    refundsNeeded,
    failedEmails,
  };
}

// ------------------------------------------------------------------ dashboard overview

export const ADMIN_RANGES = ["7d", "30d", "all"] as const;
export type AdminRange = (typeof ADMIN_RANGES)[number];

export interface AdminOverview {
  range: AdminRange;
  /** Figures that depend on the selected time range. */
  period: {
    newUsers: number;
    newListings: number;
    orders: number;
    paidOrders: number;
    /** Sum of checkout totals of paid orders, as a decimal string. */
    salesVolume: string;
  };
  /** Live figures, not affected by the range. */
  live: {
    farmers: number;
    buyers: number;
    carriers: number;
    suspendedUsers: number;
    activeListings: number;
    pendingApprovals: number;
    availableBushels: string;
    openOffers: number;
    activeBids: number;
    awaitingPayment: number;
    hiddenReviews: number;
  };
  attention: { refundsNeeded: number; failedEmails: number };
  ordersByStatus: Record<"PENDING_PAYMENT" | "PAID" | "CANCELLED" | "COMPLETED", number>;
  recent: { id: string; action: string; actorEmail: string | null; createdAt: Date }[];
}

export async function getAdminOverview(db: Db, range: AdminRange): Promise<AdminOverview> {
  const days = range === "7d" ? 7 : range === "30d" ? 30 : null;
  const since = days ? new Date(Date.now() - days * 86_400_000) : null;
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const openListing = sql`${s.listings.status} in ('ACTIVE','PARTIALLY_SOLD')`;

  const [
    roleRows,
    suspendedUsers,
    newUsers,
    newListings,
    orders,
    paidOrders,
    sales,
    activeListings,
    pendingApprovals,
    available,
    openOffers,
    activeBids,
    hiddenReviews,
    refundsNeeded,
    failedEmails,
    statusRows,
    recent,
  ] = await Promise.all([
    db
      .select({ role: s.users.role, n: count() })
      .from(s.users)
      .where(eq(s.users.status, "ACTIVE"))
      .groupBy(s.users.role),
    n(db.select({ n: count() }).from(s.users).where(eq(s.users.status, "SUSPENDED"))),
    n(
      db
        .select({ n: count() })
        .from(s.users)
        .where(since ? gte(s.users.createdAt, since) : undefined),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.listings)
        .where(since ? gte(s.listings.createdAt, since) : undefined),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.orders)
        .where(since ? gte(s.orders.createdAt, since) : undefined),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.orders)
        .where(
          and(eq(s.orders.orderStatus, "PAID"), since ? gte(s.orders.createdAt, since) : undefined),
        ),
    ),
    db
      .select({ v: sql<string>`coalesce(sum(${s.orders.checkoutTotal}), 0)::text` })
      .from(s.orders)
      .where(
        and(eq(s.orders.orderStatus, "PAID"), since ? gte(s.orders.createdAt, since) : undefined),
      ),
    n(db.select({ n: count() }).from(s.listings).where(openListing)),
    n(db.select({ n: count() }).from(s.listings).where(eq(s.listings.status, "PENDING"))),
    db
      .select({
        v: sql<string>`coalesce(sum(${s.listings.availableQuantity}) filter (where ${s.listings.quantityUnit} = 'BUSHEL'), 0)::text`,
      })
      .from(s.listings)
      .where(openListing),
    n(db.select({ n: count() }).from(s.offers).where(eq(s.offers.status, "PENDING"))),
    n(
      db
        .select({ n: count() })
        .from(s.transportationBids)
        .where(eq(s.transportationBids.status, "ACTIVE")),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.reviews)
        .where(sql`${s.reviews.moderationStatus} <> 'VISIBLE'`),
    ),
    n(
      db
        .select({ n: count() })
        .from(s.paymentWebhookEvents)
        .where(
          and(
            sql`${s.paymentWebhookEvents.error} like 'REFUND_REQUIRED%'`,
            isNull(s.paymentWebhookEvents.resolvedAt),
          ),
        ),
    ),
    n(db.select({ n: count() }).from(s.emailOutbox).where(eq(s.emailOutbox.status, "FAILED"))),
    db
      .select({ status: s.orders.orderStatus, n: count() })
      .from(s.orders)
      .groupBy(s.orders.orderStatus),
    db
      .select({
        id: s.auditEvents.id,
        action: s.auditEvents.action,
        actorEmail: s.users.email,
        createdAt: s.auditEvents.createdAt,
      })
      .from(s.auditEvents)
      .leftJoin(s.users, eq(s.auditEvents.actorUserId, s.users.id))
      .orderBy(desc(s.auditEvents.createdAt), desc(s.auditEvents.id))
      .limit(6),
  ]);

  const byRole = (r: string) => roleRows.find((x) => x.role === r)?.n ?? 0;
  const ordersByStatus = { PENDING_PAYMENT: 0, PAID: 0, CANCELLED: 0, COMPLETED: 0 };
  for (const r of statusRows) {
    if (r.status in ordersByStatus) ordersByStatus[r.status as keyof typeof ordersByStatus] = r.n;
  }
  return {
    range,
    period: {
      newUsers,
      newListings,
      orders,
      paidOrders,
      salesVolume: sales[0]?.v ?? "0",
    },
    live: {
      farmers: byRole("FARMER"),
      buyers: byRole("BUYER"),
      carriers: byRole("TRANSPORT"),
      suspendedUsers,
      activeListings,
      pendingApprovals,
      availableBushels: available[0]?.v ?? "0",
      openOffers,
      activeBids,
      awaitingPayment: ordersByStatus.PENDING_PAYMENT,
      hiddenReviews,
    },
    attention: { refundsNeeded, failedEmails },
    ordersByStatus,
    recent,
  };
}

// ------------------------------------------------------------------ users

export interface AdminUserRow {
  id: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  name: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  /** Buyers only: an administrator has checked their registration and licences. */
  verifiedBuyer: boolean;
  /** Buyers and transportation companies: founding free period / paid subscription end dates. */
  foundingUntil: Date | null;
  subscribedUntil: Date | null;
  founding: boolean;
  subscribed: boolean;
}

export async function listUsers(
  db: Db,
  q: { search?: string; role?: UserRole; status?: AccountStatus; page: number },
): Promise<PageResult<AdminUserRow>> {
  const where = and(
    q.role ? eq(s.users.role, q.role) : undefined,
    q.status ? eq(s.users.status, q.status) : undefined,
    q.search ? ilike(s.users.email, like(q.search)) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.users.id,
        email: s.users.email,
        role: s.users.role,
        status: s.users.status,
        createdAt: s.users.createdAt,
        lastLoginAt: s.users.lastLoginAt,
        farmer: s.farmerProfiles.fullName,
        buyer: s.buyerProfiles.fullName,
        company: s.transportCompanyProfiles.companyName,
        verifiedAt: s.buyerProfiles.verifiedAt,
        foundingUntil: s.memberships.foundingUntil,
        subscribedUntil: s.memberships.subscribedUntil,
      })
      .from(s.users)
      .leftJoin(s.memberships, eq(s.memberships.userId, s.users.id))
      .leftJoin(s.farmerProfiles, eq(s.farmerProfiles.userId, s.users.id))
      .leftJoin(s.buyerProfiles, eq(s.buyerProfiles.userId, s.users.id))
      .leftJoin(s.transportCompanyProfiles, eq(s.transportCompanyProfiles.userId, s.users.id))
      .where(where)
      .orderBy(desc(s.users.createdAt), desc(s.users.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.users).where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      status: r.status,
      name: r.company ?? r.farmer ?? r.buyer ?? "-",
      createdAt: r.createdAt,
      lastLoginAt: r.lastLoginAt,
      verifiedBuyer: r.verifiedAt !== null,
      ...membershipState(r),
      foundingUntil: r.foundingUntil,
      subscribedUntil: r.subscribedUntil,
    })),
    total: total?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
  };
}

/**
 * Suspends or reactivates an account. Suspension also bumps session_version so any signed-in
 * session stops working on its very next request. Admins cannot suspend themselves or other admins.
 */
export async function setUserStatus(
  db: Db,
  admin: { id: string },
  userId: string,
  status: "ACTIVE" | "SUSPENDED",
  reason?: string,
): Promise<void> {
  if (userId === admin.id) {
    throw new DomainError("CANNOT_MODERATE_SELF", "You cannot change your own account status");
  }
  await db.transaction(async (tx) => {
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, userId)).for("update");
    if (!user) throw new DomainError("NOT_FOUND", "User not found");
    if (user.role === "ADMIN") {
      throw new DomainError("CANNOT_MODERATE_ADMIN", "Administrator accounts cannot be suspended");
    }
    if (user.status === status) return;
    await tx
      .update(s.users)
      .set({
        status,
        ...(status === "SUSPENDED" ? { sessionVersion: sql`${s.users.sessionVersion} + 1` } : {}),
      })
      .where(eq(s.users.id, userId));
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: status === "SUSPENDED" ? "admin.user_suspended" : "admin.user_reactivated",
      entityType: "user",
      entityId: userId,
      metadata: { reason: reason ?? null },
    });
  });
}

// ------------------------------------------------------------------ listings

export interface AdminListingRow {
  id: string;
  commodityType: string;
  farmerName: string;
  status: ListingStatus;
  totalQuantity: string;
  availableQuantity: string;
  reservedQuantity: string;
  soldQuantity: string;
  askingPricePerBushel: string;
  specStatus: SpecStatus;
  quantityUnit: "BUSHEL" | "TON";
  createdAt: Date;
}

export async function listListings(
  db: Db,
  q: { search?: string; status?: ListingStatus; page: number },
): Promise<PageResult<AdminListingRow>> {
  const where = and(
    q.status ? eq(s.listings.status, q.status) : undefined,
    q.search
      ? or(
          ilike(s.listings.commodityType, like(q.search)),
          ilike(s.farmerProfiles.fullName, like(q.search)),
        )
      : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.listings.id,
        commodityType: s.listings.commodityType,
        farmerName: s.farmerProfiles.fullName,
        status: s.listings.status,
        totalQuantity: s.listings.totalQuantity,
        availableQuantity: s.listings.availableQuantity,
        reservedQuantity: s.listings.reservedQuantity,
        soldQuantity: s.listings.soldQuantity,
        askingPricePerBushel: s.listings.askingPricePerBushel,
        specStatus: s.listings.specStatus,
        quantityUnit: s.listings.quantityUnit,
        createdAt: s.listings.createdAt,
      })
      .from(s.listings)
      .innerJoin(s.farmerProfiles, eq(s.listings.farmerProfileId, s.farmerProfiles.id))
      .where(where)
      .orderBy(desc(s.listings.createdAt), desc(s.listings.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db
      .select({ n: count() })
      .from(s.listings)
      .innerJoin(s.farmerProfiles, eq(s.listings.farmerProfileId, s.farmerProfiles.id))
      .where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

/**
 * Removes a listing from sale on the platform's behalf. It follows exactly the same rules as the
 * seller cancelling (only the unpurchased portion; existing paid/reserved orders are untouched),
 * so an admin can never strand a buyer who already holds a reservation or has paid.
 * The seller is told why.
 */
export async function adminRemoveListing(
  db: Db,
  admin: { id: string },
  listingId: string,
  reason: string,
): Promise<CancelKind> {
  const [row] = await db
    .select({ farmerProfileId: s.listings.farmerProfileId, commodity: s.listings.commodityType })
    .from(s.listings)
    .where(eq(s.listings.id, listingId));
  if (!row) throw new DomainError("NOT_FOUND", "Listing not found");

  const { kind } = await cancelListing(db, row.farmerProfileId, listingId);

  await db.transaction(async (tx) => {
    await adminActed(tx, admin.id, {
      action: `removed the ${row.commodity} listing`,
      reason,
      affected: { kind: "FARMER", profileId: row.farmerProfileId },
      path: "/admin/listings",
      entityType: "listing",
      entityId: listingId,
    });
    const [farmer] = await tx
      .select({ userId: s.farmerProfiles.userId })
      .from(s.farmerProfiles)
      .where(eq(s.farmerProfiles.id, row.farmerProfileId));
    if (farmer) {
      await notify(tx, {
        userId: farmer.userId,
        type: "LISTING_REMOVED",
        title: `Your listing was removed: ${row.commodity}`,
        body: reason,
        entityType: "listing",
        entityId: listingId,
        email: {
          template: "LISTING_REMOVED",
          payload: {
            commodity: row.commodity,
            reason,
            link: `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/farmer/listings/${listingId}`,
          },
        },
      });
    }
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: "admin.listing_removed",
      entityType: "listing",
      entityId: listingId,
      metadata: { reason, kind },
    });
  });
  return kind;
}

// ------------------------------------------------------------------ reviews

export interface AdminReviewRow {
  id: string;
  rating: number;
  comment: string | null;
  targetType: string;
  targetName: string;
  buyerName: string;
  moderationStatus: ModerationStatus;
  createdAt: Date;
}

export async function listReviews(
  db: Db,
  q: { status?: ModerationStatus; page: number },
): Promise<PageResult<AdminReviewRow>> {
  const where = q.status ? eq(s.reviews.moderationStatus, q.status) : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.reviews.id,
        rating: s.reviews.rating,
        comment: s.reviews.comment,
        targetType: s.reviews.targetType,
        moderationStatus: s.reviews.moderationStatus,
        createdAt: s.reviews.createdAt,
        buyerName: s.buyerProfiles.fullName,
        farmerName: s.farmerProfiles.fullName,
        companyName: s.transportCompanyProfiles.companyName,
      })
      .from(s.reviews)
      .innerJoin(s.buyerProfiles, eq(s.reviews.buyerProfileId, s.buyerProfiles.id))
      .leftJoin(
        s.farmerProfiles,
        and(eq(s.reviews.targetType, "FARMER"), eq(s.reviews.targetId, s.farmerProfiles.id)),
      )
      .leftJoin(
        s.transportCompanyProfiles,
        and(
          eq(s.reviews.targetType, "TRANSPORT_COMPANY"),
          eq(s.reviews.targetId, s.transportCompanyProfiles.id),
        ),
      )
      .where(where)
      .orderBy(desc(s.reviews.createdAt), desc(s.reviews.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.reviews).where(where),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      targetType: r.targetType,
      targetName: r.companyName ?? r.farmerName ?? "-",
      buyerName: r.buyerName,
      moderationStatus: r.moderationStatus,
      createdAt: r.createdAt,
    })),
    total: total?.n ?? 0,
    page: q.page,
    pageSize: PAGE_SIZE,
  };
}

/** Hide (reversible) or remove a review, or restore it. Public ratings only count VISIBLE reviews. */
export async function moderateReview(
  db: Db,
  admin: { id: string },
  reviewId: string,
  status: ModerationStatus,
  reason?: string,
): Promise<void> {
  const updated = await db
    .update(s.reviews)
    .set({ moderationStatus: status })
    .where(eq(s.reviews.id, reviewId))
    .returning({ id: s.reviews.id });
  if (updated.length === 0) throw new DomainError("NOT_FOUND", "Review not found");
  await recordAudit(db, {
    actorUserId: admin.id,
    action: `admin.review_${status.toLowerCase()}`,
    entityType: "review",
    entityId: reviewId,
    metadata: { reason: reason ?? null },
  });
}

// ------------------------------------------------------------------ payments

export interface AdminPaymentRow {
  id: string;
  orderNumber: number;
  buyerName: string;
  amount: string;
  currency: string;
  status: string;
  provider: string;
  createdAt: Date;
}

export async function listPayments(db: Db, page: number): Promise<PageResult<AdminPaymentRow>> {
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.paymentAttempts.id,
        orderNumber: s.orders.orderNumber,
        buyerName: s.buyerProfiles.fullName,
        amount: s.paymentAttempts.amount,
        currency: s.paymentAttempts.currency,
        status: s.paymentAttempts.status,
        provider: s.paymentAttempts.provider,
        createdAt: s.paymentAttempts.createdAt,
      })
      .from(s.paymentAttempts)
      .innerJoin(s.orders, eq(s.paymentAttempts.orderId, s.orders.id))
      .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
      .orderBy(desc(s.paymentAttempts.createdAt), desc(s.paymentAttempts.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(page)),
    db.select({ n: count() }).from(s.paymentAttempts),
  ]);
  return { rows, total: total?.n ?? 0, page, pageSize: PAGE_SIZE };
}

export interface PaymentIssueRow {
  id: string;
  kind: "REFUND_REQUIRED" | "AMOUNT_MISMATCH" | "OTHER";
  detail: string;
  orderId: string | null;
  orderNumber: number | null;
  amount: string | null;
  receivedAt: Date;
  resolvedAt: Date | null;
  resolutionNote: string | null;
}

/**
 * Webhook events that need a human: money taken for an order that can no longer be fulfilled
 * (refund the buyer in the payment provider's dashboard), or an amount that did not match.
 */
export async function listPaymentIssues(
  db: Db,
  opts: { includeResolved?: boolean } = {},
): Promise<PaymentIssueRow[]> {
  const rows = await db
    .select({
      id: s.paymentWebhookEvents.id,
      error: s.paymentWebhookEvents.error,
      receivedAt: s.paymentWebhookEvents.receivedAt,
      resolvedAt: s.paymentWebhookEvents.resolvedAt,
      resolutionNote: s.paymentWebhookEvents.resolutionNote,
      orderId: s.orders.id,
      orderNumber: s.orders.orderNumber,
      amount: sql<string | null>`${s.auditEvents.metadata}->>'amount'`,
    })
    .from(s.paymentWebhookEvents)
    .leftJoin(
      s.auditEvents,
      and(
        sql`${s.auditEvents.metadata}->>'eventId' = ${s.paymentWebhookEvents.providerEventId}`,
        sql`${s.auditEvents.action} in ('payment.refund_required','payment.amount_mismatch')`,
      ),
    )
    .leftJoin(s.orders, sql`${s.orders.id}::text = ${s.auditEvents.entityId}`)
    .where(
      and(
        isNotNull(s.paymentWebhookEvents.error),
        opts.includeResolved ? undefined : isNull(s.paymentWebhookEvents.resolvedAt),
        sql`(${s.paymentWebhookEvents.error} like 'REFUND_REQUIRED%' or ${s.paymentWebhookEvents.error} like 'expected %')`,
      ),
    )
    .orderBy(desc(s.paymentWebhookEvents.receivedAt))
    .limit(100);
  return rows.map((r) => ({
    id: r.id,
    kind: r.error?.startsWith("REFUND_REQUIRED")
      ? "REFUND_REQUIRED"
      : r.error?.startsWith("expected")
        ? "AMOUNT_MISMATCH"
        : "OTHER",
    detail: r.error ?? "",
    orderId: r.orderId,
    orderNumber: r.orderNumber,
    amount: r.amount,
    receivedAt: r.receivedAt,
    resolvedAt: r.resolvedAt,
    resolutionNote: r.resolutionNote,
  }));
}

export async function resolvePaymentIssue(
  db: Db,
  admin: { id: string },
  eventRowId: string,
  note: string,
): Promise<void> {
  const updated = await db
    .update(s.paymentWebhookEvents)
    .set({ resolvedAt: sql`now()`, resolutionNote: note })
    .where(
      and(eq(s.paymentWebhookEvents.id, eventRowId), isNull(s.paymentWebhookEvents.resolvedAt)),
    )
    .returning({ id: s.paymentWebhookEvents.id });
  if (updated.length === 0) {
    throw new DomainError("NOT_FOUND", "Issue not found or already resolved");
  }
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.payment_issue_resolved",
    entityType: "payment_event",
    entityId: eventRowId,
    metadata: { note },
  });
}

// ------------------------------------------------------------------ emails

export interface AdminEmailRow {
  id: string;
  toEmail: string;
  template: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
}

export async function listFailedEmails(db: Db): Promise<AdminEmailRow[]> {
  return db
    .select({
      id: s.emailOutbox.id,
      toEmail: s.emailOutbox.toEmail,
      template: s.emailOutbox.template,
      status: s.emailOutbox.status,
      attempts: s.emailOutbox.attempts,
      lastError: s.emailOutbox.lastError,
      createdAt: s.emailOutbox.createdAt,
    })
    .from(s.emailOutbox)
    .where(eq(s.emailOutbox.status, "FAILED"))
    .orderBy(desc(s.emailOutbox.createdAt))
    .limit(100);
}

/** Puts a FAILED email back in the queue (e.g. after fixing SMTP settings). */
export async function retryEmail(db: Db, admin: { id: string }, emailId: string): Promise<void> {
  const updated = await db
    .update(s.emailOutbox)
    .set({ status: "PENDING", attempts: 0, lastError: null, nextAttemptAt: sql`now()` })
    .where(and(eq(s.emailOutbox.id, emailId), eq(s.emailOutbox.status, "FAILED")))
    .returning({ id: s.emailOutbox.id });
  if (updated.length === 0) throw new DomainError("NOT_FOUND", "Failed email not found");
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.email_retried",
    entityType: "email",
    entityId: emailId,
  });
}

// ------------------------------------------------------------------ audit log

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export async function listAudit(
  db: Db,
  q: { action?: string; page: number },
): Promise<PageResult<AuditRow>> {
  const where = q.action ? ilike(s.auditEvents.action, like(q.action)) : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.auditEvents.id,
        action: s.auditEvents.action,
        entityType: s.auditEvents.entityType,
        entityId: s.auditEvents.entityId,
        actorEmail: s.users.email,
        metadata: s.auditEvents.metadata,
        createdAt: s.auditEvents.createdAt,
      })
      .from(s.auditEvents)
      .leftJoin(s.users, eq(s.auditEvents.actorUserId, s.users.id))
      .where(where)
      .orderBy(desc(s.auditEvents.createdAt), desc(s.auditEvents.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.auditEvents).where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

// ------------------------------------------------------------------ orders, offers, bids

export interface AdminOrderRow {
  id: string;
  orderNumber: number;
  commodity: string;
  farmerName: string;
  buyerName: string;
  quantity: string;
  checkoutTotal: string;
  commodityTotal: string;
  platformFeeAmount: string;
  orderStatus: string;
  paymentStatus: string;
  invoiceSentAt: Date | null;
  buyerConfirmedPaidAt: Date | null;
  sellerConfirmedPaidAt: Date | null;
  /** Where the buyer and seller stand on the off-platform payment for the grain. */
  settlement: SettlementStage;
  carrier: string | null;
  createdAt: Date;
}

/** "In process" = the platform fee is paid but buyer and seller have not both confirmed yet. */
export type OrderView = "in_process" | "settled" | "fee_unpaid";

export async function listOrders(
  db: Db,
  q: { status?: string; view?: OrderView; page: number },
): Promise<PageResult<AdminOrderRow>> {
  const viewFilter =
    q.view === "in_process"
      ? and(
          eq(s.orders.paymentStatus, "SUCCEEDED"),
          or(isNull(s.orders.buyerConfirmedPaidAt), isNull(s.orders.sellerConfirmedPaidAt)),
        )
      : q.view === "settled"
        ? and(isNotNull(s.orders.buyerConfirmedPaidAt), isNotNull(s.orders.sellerConfirmedPaidAt))
        : q.view === "fee_unpaid"
          ? eq(s.orders.orderStatus, "PENDING_PAYMENT")
          : undefined;
  const where = and(q.status ? sql`${s.orders.orderStatus} = ${q.status}` : undefined, viewFilter);
  const [found, [total]] = await Promise.all([
    db
      .select({
        id: s.orders.id,
        orderNumber: s.orders.orderNumber,
        commodity: s.listings.commodityType,
        farmerName: s.farmerProfiles.fullName,
        buyerName: s.buyerProfiles.fullName,
        quantity: s.orders.purchasedQuantity,
        checkoutTotal: s.orders.checkoutTotal,
        commodityTotal: s.orders.commodityTotal,
        platformFeeAmount: s.orders.platformFeeAmount,
        orderStatus: s.orders.orderStatus,
        paymentStatus: s.orders.paymentStatus,
        invoiceSentAt: s.orders.invoiceSentAt,
        buyerConfirmedPaidAt: s.orders.buyerConfirmedPaidAt,
        sellerConfirmedPaidAt: s.orders.sellerConfirmedPaidAt,
        carrier: s.transportCompanyProfiles.companyName,
        createdAt: s.orders.createdAt,
      })
      .from(s.orders)
      .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
      .innerJoin(s.farmerProfiles, eq(s.orders.farmerProfileId, s.farmerProfiles.id))
      .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
      .leftJoin(
        s.transportationBids,
        eq(s.orders.selectedTransportationBidId, s.transportationBids.id),
      )
      .leftJoin(
        s.transportCompanyProfiles,
        eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
      )
      .where(where)
      .orderBy(desc(s.orders.createdAt), desc(s.orders.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.orders).where(where),
  ]);
  const rows = found.map((r) => ({ ...r, settlement: settlementStage(r) }));
  return { rows, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

/** Cancels an unpaid order (releasing its reserved bushels) and tells the buyer. */
export async function adminCancelOrderWithNotice(
  db: Db,
  admin: { id: string },
  orderId: string,
  reason: string,
): Promise<void> {
  const { buyerProfileId, orderNumber } = await adminCancelOrder(db, admin, orderId);
  await adminActed(db, admin.id, {
    action: `cancelled order GH-${orderNumber}`,
    reason,
    affected: { kind: "BUYER", profileId: buyerProfileId },
    path: "/admin/orders",
    entityType: "order",
    entityId: orderId,
  });
  const [buyer] = await db
    .select({ userId: s.buyerProfiles.userId })
    .from(s.buyerProfiles)
    .where(eq(s.buyerProfiles.id, buyerProfileId));
  if (buyer) {
    await notify(db, {
      userId: buyer.userId,
      type: "ORDER_CANCELLED_BY_ADMIN",
      title: `Order GH-${orderNumber} was cancelled`,
      body: reason,
      entityType: "order",
      entityId: orderId,
    });
  }
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.order_cancelled",
    entityType: "order",
    entityId: orderId,
    metadata: { reason },
  });
}

export interface AdminOfferRow {
  id: string;
  commodity: string;
  buyerName: string;
  quantity: string;
  price: string;
  status: string;
  createdAt: Date;
}

export async function listOffers(
  db: Db,
  q: { status?: string; page: number },
): Promise<PageResult<AdminOfferRow>> {
  const where = q.status ? sql`${s.offers.status} = ${q.status}` : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.offers.id,
        commodity: s.listings.commodityType,
        buyerName: s.buyerProfiles.fullName,
        quantity: s.offers.requestedQuantity,
        price: s.offers.proposedPricePerBushel,
        status: s.offers.status,
        createdAt: s.offers.createdAt,
      })
      .from(s.offers)
      .innerJoin(s.listings, eq(s.offers.listingId, s.listings.id))
      .innerJoin(s.buyerProfiles, eq(s.offers.buyerProfileId, s.buyerProfiles.id))
      .where(where)
      .orderBy(desc(s.offers.createdAt), desc(s.offers.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.offers).where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

/** Closes an open (pending) offer. Accepted offers are managed through their order. */
export async function adminCancelOffer(
  db: Db,
  admin: { id: string },
  offerId: string,
  reason: string,
): Promise<void> {
  const updated = await db
    .update(s.offers)
    .set({ status: "CANCELLED", respondedAt: sql`now()` })
    .where(and(eq(s.offers.id, offerId), eq(s.offers.status, "PENDING")))
    .returning({ id: s.offers.id });
  if (updated.length === 0) throw new DomainError("NOT_FOUND", "No open offer with that id");
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.offer_cancelled",
    entityType: "offer",
    entityId: offerId,
    metadata: { reason },
  });
}

export interface AdminBidRow {
  id: string;
  /** Null only for listing-level quotes made before bids moved to paid orders. */
  orderNumber: number | null;
  commodity: string;
  company: string;
  amount: string;
  status: string;
  createdAt: Date;
}

export async function listBids(
  db: Db,
  q: { status?: string; page: number },
): Promise<PageResult<AdminBidRow>> {
  const where = q.status ? sql`${s.transportationBids.status} = ${q.status}` : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: s.transportationBids.id,
        orderNumber: s.orders.orderNumber,
        commodity: s.listings.commodityType,
        company: s.transportCompanyProfiles.companyName,
        amount: s.transportationBids.quotedAmount,
        status: s.transportationBids.status,
        createdAt: s.transportationBids.createdAt,
      })
      .from(s.transportationBids)
      .innerJoin(s.listings, eq(s.transportationBids.listingId, s.listings.id))
      .leftJoin(s.orders, eq(s.transportationBids.orderId, s.orders.id))
      .innerJoin(
        s.transportCompanyProfiles,
        eq(s.transportationBids.transportCompanyProfileId, s.transportCompanyProfiles.id),
      )
      .where(where)
      .orderBy(desc(s.transportationBids.createdAt), desc(s.transportationBids.id))
      .limit(PAGE_SIZE)
      .offset(offsetOf(q.page)),
    db.select({ n: count() }).from(s.transportationBids).where(where),
  ]);
  return { rows, total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

/** Withdraws an ACTIVE bid. A SELECTED bid is locked: a buyer already relies on it. */
export async function adminWithdrawBid(
  db: Db,
  admin: { id: string },
  bidId: string,
  reason: string,
): Promise<void> {
  const updated = await db
    .update(s.transportationBids)
    .set({ status: "WITHDRAWN", withdrawnAt: sql`now()` })
    .where(and(eq(s.transportationBids.id, bidId), eq(s.transportationBids.status, "ACTIVE")))
    .returning({ id: s.transportationBids.id });
  if (updated.length === 0) {
    throw new DomainError("NOT_FOUND", "No active bid with that id (selected bids are locked)");
  }
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.bid_withdrawn",
    entityType: "bid",
    entityId: bidId,
    metadata: { reason },
  });
}

/** Approves a listing that is waiting for review (only when LISTING_APPROVAL_REQUIRED is on). */
export async function approveListing(
  db: Db,
  admin: { id: string },
  listingId: string,
): Promise<void> {
  const updated = await db
    .update(s.listings)
    .set({ status: "ACTIVE" })
    .where(and(eq(s.listings.id, listingId), eq(s.listings.status, "PENDING")))
    .returning({
      farmerProfileId: s.listings.farmerProfileId,
      commodity: s.listings.commodityType,
    });
  if (updated.length === 0) throw new DomainError("NOT_FOUND", "No pending listing with that id");
  await adminActed(db, admin.id, {
    action: `approved the ${updated[0].commodity} listing`,
    affected: { kind: "FARMER", profileId: updated[0].farmerProfileId },
    path: "/admin/listings",
    entityType: "listing",
    entityId: listingId,
  });
  const [farmer] = await db
    .select({ userId: s.farmerProfiles.userId })
    .from(s.farmerProfiles)
    .where(eq(s.farmerProfiles.id, updated[0].farmerProfileId));
  if (farmer) {
    await notify(db, {
      userId: farmer.userId,
      type: "LISTING_APPROVED",
      title: `Your listing is live: ${updated[0].commodity}`,
      entityType: "listing",
      entityId: listingId,
    });
  }
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.listing_approved",
    entityType: "listing",
    entityId: listingId,
  });
}

/**
 * Issues the refund for a payment problem through the payment provider (the platform account holds
 * the money), then marks the problem handled. Per the client, only the seller may offer a refund, so
 * this is run on the seller's instruction and the instruction is recorded in the note.
 * Idempotent per event: a repeat click cannot refund twice.
 */
export async function refundPaymentIssue(
  db: Db,
  admin: { id: string },
  provider: PaymentProvider,
  eventRowId: string,
  note: string,
): Promise<{ refundId: string }> {
  const issue = (await listPaymentIssues(db)).find((i) => i.id === eventRowId);
  if (!issue) throw new DomainError("NOT_FOUND", "Issue not found or already resolved");
  if (issue.kind !== "REFUND_REQUIRED" || !issue.orderId) {
    throw new DomainError("NOT_REFUNDABLE", "Only refund-required payments can be refunded here");
  }
  const [attempt] = await db
    .select()
    .from(s.paymentAttempts)
    .where(
      and(eq(s.paymentAttempts.orderId, issue.orderId), eq(s.paymentAttempts.status, "SUCCEEDED")),
    )
    .orderBy(desc(s.paymentAttempts.createdAt))
    .limit(1);
  if (!attempt?.providerReference || attempt.provider !== provider.name) {
    throw new DomainError("NOT_REFUNDABLE", "No refundable payment found for this order");
  }

  const result = await provider.refund({
    providerReference: attempt.providerReference,
    currency: attempt.currency,
    idempotencyKey: `refund:${eventRowId}`,
    reason: note,
  });

  await db.insert(s.orderEvents).values({
    orderId: issue.orderId,
    type: "PAYMENT_REFUNDED",
    actorUserId: admin.id,
    metadata: { refundId: result.refundId, amount: attempt.amount, note },
  });
  await resolvePaymentIssue(db, admin, eventRowId, `${note} (refund ${result.refundId})`);
  await recordAudit(db, {
    actorUserId: admin.id,
    action: "admin.payment_refunded",
    entityType: "order",
    entityId: issue.orderId,
    metadata: { refundId: result.refundId, amount: attempt.amount },
  });
  return { refundId: result.refundId };
}

/**
 * Marks a buyer as verified (or removes the mark). The scope records what was actually checked and
 * is shown beside the badge with the date; the audit trail keeps who did it and when.
 */
export async function setBuyerVerification(
  db: Db,
  admin: { id: string },
  userId: string,
  verified: boolean,
  scope?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [buyer] = await tx
      .select({ id: s.buyerProfiles.id })
      .from(s.buyerProfiles)
      .where(eq(s.buyerProfiles.userId, userId))
      .for("update");
    if (!buyer) throw new DomainError("NOT_FOUND", "Buyer not found");
    await tx
      .update(s.buyerProfiles)
      .set(
        verified
          ? { verifiedAt: new Date(), verificationScope: scope ?? null }
          : { verifiedAt: null, verificationScope: null },
      )
      .where(eq(s.buyerProfiles.id, buyer.id));
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: verified ? "admin.buyer_verified" : "admin.buyer_unverified",
      entityType: "buyer_profile",
      entityId: buyer.id,
      metadata: { scope: scope ?? null },
    });
  });
}

/**
 * Sets how a listing's specifications are backed (sample tested / officially inspected / ...). Only
 * an administrator can set the two confirmed statuses, and they need specs to confirm.
 */
export async function setListingSpecStatus(
  db: Db,
  admin: { id: string },
  listingId: string,
  status: SpecStatus,
  note?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.listings)
      .where(eq(s.listings.id, listingId))
      .for("update");
    if (!row) throw new DomainError("NOT_FOUND", "Listing not found");
    const hasSpecs = [row.testWeight, row.moisturePct, row.proteinPct, row.dockagePct].some(
      (v) => v !== null,
    );
    if (status !== "NOT_VERIFIED" && !hasSpecs) {
      throw new DomainError("NO_SPECS", "This listing has no specifications to confirm");
    }
    const confirmed = status === "SAMPLE_TESTED" || status === "OFFICIALLY_INSPECTED";
    await tx
      .update(s.listings)
      .set({
        specStatus: status,
        specVerifiedAt: confirmed ? new Date() : null,
        specVerificationNote: confirmed ? (note ?? null) : null,
      })
      .where(eq(s.listings.id, listingId));
    await recordAudit(tx, {
      actorUserId: admin.id,
      action: "admin.listing_spec_status",
      entityType: "listing",
      entityId: listingId,
      metadata: { from: row.specStatus, to: status, note: note ?? null },
    });
  });
}
