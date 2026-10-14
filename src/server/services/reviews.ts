import { and, desc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { reviewReceived } from "./events";
import { canReview, summarizeRatings } from "@/lib/domain/rules";
import type { ReviewTargetType } from "@/lib/constants/enums";

type Db = NodePgDatabase<Record<string, unknown>>;

const isUniqueViolation = (err: unknown) =>
  (err as { cause?: { code?: string }; code?: string }).cause?.code === "23505";

export interface RatingSummary {
  /** "4.50", or null when there are no visible reviews. */
  average: string | null;
  count: number;
}

// ------------------------------------------------------------------ commands

/**
 * Verified review: only the buyer of a PAID order, once per reviewed party per order. The target is
 * derived from the order on the server (the browser can never name an arbitrary profile). The
 * database UNIQUE constraint backs the duplicate check, so a double-click cannot create two.
 */
export async function createReview(
  db: Db,
  buyerProfileId: string,
  input: { orderId: string; targetType: ReviewTargetType; rating: number; comment?: string },
) {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(s.orders)
      .where(and(eq(s.orders.id, input.orderId), eq(s.orders.buyerProfileId, buyerProfileId)))
      .for("share");
    if (!order) throw new DomainError("NOT_FOUND", "Order not found");

    let targetId: string;
    if (input.targetType === "FARMER") {
      targetId = order.farmerProfileId;
    } else {
      if (!order.selectedTransportationBidId) {
        throw new DomainError(
          "NO_TRANSPORT",
          "No transportation company was selected for this order",
        );
      }
      const [bid] = await tx
        .select({ companyId: s.transportationBids.transportCompanyProfileId })
        .from(s.transportationBids)
        .where(eq(s.transportationBids.id, order.selectedTransportationBidId));
      targetId = bid.companyId;
    }

    const [existing] = await tx
      .select({ id: s.reviews.id })
      .from(s.reviews)
      .where(
        and(
          eq(s.reviews.orderId, order.id),
          eq(s.reviews.buyerProfileId, buyerProfileId),
          eq(s.reviews.targetType, input.targetType),
          eq(s.reviews.targetId, targetId),
        ),
      );

    const check = canReview({
      order,
      reviewerBuyerProfileId: buyerProfileId,
      targetType: input.targetType,
      alreadyReviewed: !!existing,
    });
    if (!check.ok) throw new DomainError(check.code, check.message);

    try {
      const [row] = await tx
        .insert(s.reviews)
        .values({
          orderId: order.id,
          buyerProfileId,
          targetType: input.targetType,
          targetId,
          rating: input.rating,
          comment: input.comment ?? null,
        })
        .returning();
      await reviewReceived(tx, row);
      return row;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new DomainError("DUPLICATE_REVIEW", "You already reviewed this party for this order");
      }
      throw err;
    }
  });
}

// ------------------------------------------------------------------ queries

export interface OrderReviewState {
  farmer: { rating: number; comment: string | null } | null;
  /** null when no carrier was selected for the order (nothing to review). */
  carrier: { reviewable: true; review: { rating: number; comment: string | null } | null } | null;
  /** Order is paid, so reviews are open. */
  open: boolean;
}

export async function getOrderReviewState(
  db: Db,
  buyerProfileId: string,
  orderId: string,
): Promise<OrderReviewState | null> {
  const [order] = await db
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyerProfileId)));
  if (!order) return null;

  const rows = await db
    .select({
      targetType: s.reviews.targetType,
      rating: s.reviews.rating,
      comment: s.reviews.comment,
    })
    .from(s.reviews)
    .where(and(eq(s.reviews.orderId, orderId), eq(s.reviews.buyerProfileId, buyerProfileId)));
  const pick = (t: ReviewTargetType) => {
    const r = rows.find((x) => x.targetType === t);
    return r ? { rating: r.rating, comment: r.comment } : null;
  };

  return {
    open: order.orderStatus === "PAID" || order.orderStatus === "COMPLETED",
    farmer: pick("FARMER"),
    carrier: order.selectedTransportationBidId
      ? { reviewable: true, review: pick("TRANSPORT_COMPANY") }
      : null,
  };
}

/** Average and count of VISIBLE reviews (hidden/removed ones never count). */
export async function getRatingSummaries(
  db: Db,
  targetType: ReviewTargetType,
  targetIds: string[],
): Promise<Map<string, RatingSummary>> {
  const out = new Map<string, RatingSummary>();
  if (targetIds.length === 0) return out;
  const rows = await db
    .select({
      targetId: s.reviews.targetId,
      rating: s.reviews.rating,
      moderationStatus: s.reviews.moderationStatus,
    })
    .from(s.reviews)
    .where(and(eq(s.reviews.targetType, targetType), inArray(s.reviews.targetId, targetIds)));
  for (const id of targetIds) {
    out.set(id, summarizeRatings(rows.filter((r) => r.targetId === id)));
  }
  return out;
}

export async function getRatingSummary(
  db: Db,
  targetType: ReviewTargetType,
  targetId: string,
): Promise<RatingSummary> {
  return (
    (await getRatingSummaries(db, targetType, [targetId])).get(targetId) ?? {
      average: null,
      count: 0,
    }
  );
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  buyerName: string;
  createdAt: Date;
}

/** Visible reviews shown on a seller's or carrier's profile. Reviews are never anonymous. */
export async function getReviewsForTarget(
  db: Db,
  targetType: ReviewTargetType,
  targetId: string,
  limit = 20,
): Promise<PublicReview[]> {
  const rows = await db
    .select({
      id: s.reviews.id,
      rating: s.reviews.rating,
      comment: s.reviews.comment,
      createdAt: s.reviews.createdAt,
      buyerName: s.buyerProfiles.fullName,
    })
    .from(s.reviews)
    .innerJoin(s.buyerProfiles, eq(s.reviews.buyerProfileId, s.buyerProfiles.id))
    .where(
      and(
        eq(s.reviews.targetType, targetType),
        eq(s.reviews.targetId, targetId),
        eq(s.reviews.moderationStatus, "VISIBLE"),
      ),
    )
    .orderBy(desc(s.reviews.createdAt))
    .limit(limit);
  return rows;
}
