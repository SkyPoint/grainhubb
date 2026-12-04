import { randomUUID } from "node:crypto";
import { and, desc, eq, lte } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { logger } from "../logging/logger";
import { dec } from "@/lib/money/decimal";
import type { PaymentProvider, PaymentEvent } from "../integrations/payment/types";
import { finalizeOrderPaid } from "./orders";
import { recordAudit } from "./audit";
import { refundNeeded } from "./events";
import type { MaybeTracer } from "./trace";

type Db = NodePgDatabase<Record<string, unknown>>;
export type PaymentAttemptRow = typeof s.paymentAttempts.$inferSelect;

// ------------------------------------------------------------------ start checkout

/** Locks the buyer's order and checks it can still be paid (unpaid, reservation live). */
async function lockPayableOrder(
  tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
  buyer: { profileId: string },
  orderId: string,
  now: Date,
) {
  const [order] = await tx
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyer.profileId)))
    .for("update");
  if (!order) throw new DomainError("NOT_FOUND", "Order not found");
  if (order.orderStatus !== "PENDING_PAYMENT" || order.paymentStatus !== "PENDING") {
    throw new DomainError("NOT_PAYABLE", "This order can no longer be paid");
  }
  const [reservation] = await tx
    .select()
    .from(s.inventoryReservations)
    .where(eq(s.inventoryReservations.orderId, orderId));
  if (!reservation || reservation.status !== "ACTIVE" || reservation.expiresAt <= now) {
    throw new DomainError("RESERVATION_EXPIRED", "The reservation for this order has expired");
  }
  return order;
}

/**
 * An order with no platform fee (an admin set the buyer's per-ton rate to $0, e.g. for founding
 * members) has nothing to charge: the buyer's confirmation at checkout confirms it directly.
 * Returns false, doing nothing, when the order does have a fee (use startCheckout).
 */
export async function confirmNoFeeOrder(
  db: Db,
  buyer: { profileId: string; userId: string },
  orderId: string,
  now = new Date(),
): Promise<boolean> {
  const free = await db.transaction(async (tx) => {
    const order = await lockPayableOrder(tx, buyer, orderId, now);
    return !dec(order.platformFeeAmount).gt(0);
  });
  if (!free) return false;
  await finalizeOrderPaid(db, orderId, { providerReference: "no_fee" });
  return true;
}

/**
 * Creates a payment attempt for the order's PLATFORM FEE ONLY and asks the provider for a hosted
 * checkout page. The commodity itself is settled directly between buyer and seller (the seller
 * invoices the buyer off platform), so the amount comes only from orders.platform_fee_amount: there
 * is no code path that can add the commodity price or a transportation charge.
 */
export async function startCheckout(
  db: Db,
  buyer: { profileId: string; userId: string },
  orderId: string,
  provider: PaymentProvider,
  opts: { currency: string; successUrl: string; cancelUrl: string; now?: Date },
): Promise<{ attemptId: string; redirectUrl: string }> {
  const now = opts.now ?? new Date();

  // 1) Validate and open the attempt in one short transaction (no network call inside it).
  const { attempt, order } = await db.transaction(async (tx) => {
    const order = await lockPayableOrder(tx, buyer, orderId, now);
    if (!dec(order.platformFeeAmount).gt(0)) {
      // Nothing to charge: the buyer's rate is $0 (see confirmNoFeeOrder).
      throw new DomainError("NO_PLATFORM_FEE", "There is no platform fee to pay on this order");
    }

    // A buyer retrying supersedes any earlier unfinished attempt.
    await tx
      .update(s.paymentAttempts)
      .set({ status: "CANCELLED" })
      .where(and(eq(s.paymentAttempts.orderId, orderId), eq(s.paymentAttempts.status, "PENDING")));

    const [attempt] = await tx
      .insert(s.paymentAttempts)
      .values({
        orderId,
        provider: provider.name,
        amount: order.platformFeeAmount,
        currency: opts.currency,
        idempotencyKey: `${orderId}:${randomUUID()}`,
      })
      .returning();
    await tx.insert(s.orderEvents).values({
      orderId,
      type: "CHECKOUT_STARTED",
      actorUserId: buyer.userId,
      metadata: { attemptId: attempt.id, amount: attempt.amount },
    });
    return { attempt, order };
  });

  // 2) Talk to the provider outside the transaction; record the outcome either way.
  try {
    const session = await provider.createCheckout({
      orderId,
      orderNumber: order.orderNumber,
      attemptId: attempt.id,
      amount: attempt.amount,
      currency: attempt.currency,
      description: `GrainHubb order GH-${order.orderNumber}`,
      successUrl: opts.successUrl,
      cancelUrl: opts.cancelUrl,
      idempotencyKey: attempt.idempotencyKey,
    });
    await db
      .update(s.paymentAttempts)
      .set({ providerReference: session.providerReference })
      .where(eq(s.paymentAttempts.id, attempt.id));
    return { attemptId: attempt.id, redirectUrl: session.redirectUrl };
  } catch (err) {
    logger.error({ err, orderId }, "payment provider rejected checkout creation");
    await db
      .update(s.paymentAttempts)
      .set({ status: "FAILED" })
      .where(eq(s.paymentAttempts.id, attempt.id));
    throw new DomainError(
      "PAYMENT_INIT_FAILED",
      "We could not start the payment. Please try again.",
    );
  }
}

// ------------------------------------------------------------------ webhook processing

export type WebhookOutcome =
  | "APPLIED"
  | "DUPLICATE"
  | "UNKNOWN_REFERENCE"
  | "AMOUNT_MISMATCH"
  | "REFUND_REQUIRED"
  | "FAILURE_RECORDED"
  | "CANCELLATION_RECORDED";

/**
 * Applies a verified provider event. Idempotent at two levels:
 *  1. provider_event_id is UNIQUE: a redelivered event is recognised and skipped;
 *  2. finalizeOrderPaid is itself idempotent (it locks the order and checks it is not already paid),
 *     so even a crash between steps, or two simultaneous deliveries, cannot sell twice.
 * The browser's return to a success page is NEVER used to mark an order paid: only this path does.
 */
export async function processPaymentEvent(
  db: Db,
  provider: string,
  event: PaymentEvent,
  t?: MaybeTracer,
): Promise<WebhookOutcome> {
  t?.step("write", "INSERT payment_webhook_events ON CONFLICT (provider, event id) DO NOTHING");
  const inserted = await db
    .insert(s.paymentWebhookEvents)
    .values({ provider, providerEventId: event.id, type: event.type, payload: event.raw })
    .onConflictDoNothing()
    .returning({ id: s.paymentWebhookEvents.id });

  let eventRowId: string;
  if (inserted[0]) {
    eventRowId = inserted[0].id;
  } else {
    const [existing] = await db
      .select()
      .from(s.paymentWebhookEvents)
      .where(
        and(
          eq(s.paymentWebhookEvents.provider, provider),
          eq(s.paymentWebhookEvents.providerEventId, event.id),
        ),
      );
    if (existing.processedAt) {
      t?.step("rule", "IDEMPOTENT: this event id was already processed, skipping");
      return "DUPLICATE";
    }
    eventRowId = existing.id; // earlier delivery crashed before finishing: safe to run again
  }

  const finish = (outcome: WebhookOutcome, error?: string) =>
    db
      .update(s.paymentWebhookEvents)
      .set({ processedAt: new Date(), error: error ?? null })
      .where(eq(s.paymentWebhookEvents.id, eventRowId))
      .then(() => outcome);

  const [attempt] = await db
    .select()
    .from(s.paymentAttempts)
    .where(
      and(
        eq(s.paymentAttempts.provider, provider),
        eq(s.paymentAttempts.providerReference, event.providerReference),
      ),
    );
  if (!attempt) {
    logger.warn({ eventId: event.id }, "payment event for unknown reference");
    return finish("UNKNOWN_REFERENCE", "unknown provider reference");
  }

  if (event.type === "payment.failed") {
    t?.step(
      "write",
      "UPDATE payment_attempts SET status = FAILED (order stays payable until the reservation expires)",
    );
    await db
      .update(s.paymentAttempts)
      .set({ status: "FAILED" })
      .where(and(eq(s.paymentAttempts.id, attempt.id), eq(s.paymentAttempts.status, "PENDING")));
    await db.insert(s.orderEvents).values({
      orderId: attempt.orderId,
      type: "PAYMENT_FAILED",
      metadata: { attemptId: attempt.id },
    });
    return finish("FAILURE_RECORDED");
  }
  if (event.type === "payment.cancelled") {
    await db
      .update(s.paymentAttempts)
      .set({ status: "CANCELLED" })
      .where(and(eq(s.paymentAttempts.id, attempt.id), eq(s.paymentAttempts.status, "PENDING")));
    await db.insert(s.orderEvents).values({
      orderId: attempt.orderId,
      type: "PAYMENT_CANCELLED",
      metadata: { attemptId: attempt.id },
    });
    return finish("CANCELLATION_RECORDED");
  }

  // payment.succeeded: never trust the event's amount, compare with what we asked for.
  if (
    !dec(event.amount).eq(attempt.amount) ||
    event.currency.toUpperCase() !== attempt.currency.toUpperCase()
  ) {
    t?.step("rule", "AMOUNT MISMATCH: refusing to finalize the order", {
      expected: attempt.amount,
      got: event.amount,
    });
    logger.error(
      { eventId: event.id, expected: attempt.amount, got: event.amount },
      "payment amount mismatch",
    );
    await recordAudit(db, {
      action: "payment.amount_mismatch",
      entityType: "order",
      entityId: attempt.orderId,
      metadata: { expected: attempt.amount, got: event.amount, eventId: event.id },
    });
    return finish(
      "AMOUNT_MISMATCH",
      `expected ${attempt.amount} ${attempt.currency}, got ${event.amount} ${event.currency}`,
    );
  }

  try {
    const result = await finalizeOrderPaid(
      db,
      attempt.orderId,
      { providerReference: event.providerReference },
      t,
    );
    await db
      .update(s.paymentAttempts)
      .set({ status: "SUCCEEDED" })
      .where(eq(s.paymentAttempts.id, attempt.id));
    return finish(result.applied ? "APPLIED" : "DUPLICATE");
  } catch (err) {
    if (
      err instanceof DomainError &&
      (err.code === "RESERVATION_LOST" || err.code === "ORDER_CLOSED")
    ) {
      // Money was taken but the stock is gone (reservation expired first). Needs a human refund.
      await db
        .update(s.paymentAttempts)
        .set({ status: "SUCCEEDED" })
        .where(eq(s.paymentAttempts.id, attempt.id));
      await recordAudit(db, {
        action: "payment.refund_required",
        entityType: "order",
        entityId: attempt.orderId,
        metadata: { reason: err.code, eventId: event.id, amount: attempt.amount },
      });
      await refundNeeded(db, attempt.orderId, attempt.amount);
      logger.error(
        { orderId: attempt.orderId, code: err.code },
        "payment succeeded but order cannot be fulfilled: refund required",
      );
      return finish("REFUND_REQUIRED", `REFUND_REQUIRED: ${err.code}`);
    }
    throw err; // unexpected: leave processedAt null so the provider's retry re-runs it
  }
}

// ------------------------------------------------------------------ webhook safety net

/**
 * Standard provider advice: fulfil from the webhook AND when the buyer returns, because webhooks can be
 * late (or, if the endpoint is misconfigured, never arrive). Asks the provider directly about the
 * order's open attempt and applies the answer through the same idempotent path as the webhook.
 * Nothing the browser sends is trusted. Returns null when there is nothing (yet) to apply.
 */
export async function reconcilePendingPayment(
  db: Db,
  provider: PaymentProvider,
  orderId: string,
): Promise<WebhookOutcome | null> {
  if (!provider.lookupCheckout) return null;
  const [attempt] = await db
    .select()
    .from(s.paymentAttempts)
    .where(
      and(
        eq(s.paymentAttempts.orderId, orderId),
        eq(s.paymentAttempts.provider, provider.name),
        eq(s.paymentAttempts.status, "PENDING"),
      ),
    )
    .orderBy(desc(s.paymentAttempts.createdAt))
    .limit(1);
  if (!attempt?.providerReference) return null;
  const event = await provider.lookupCheckout(attempt.providerReference);
  if (!event) return null;
  const outcome = await processPaymentEvent(db, provider.name, event);
  if (outcome === "APPLIED") {
    logger.warn({ orderId }, "payment applied from a provider lookup: check webhook delivery");
  }
  return outcome;
}

/** Same safety net for the expiry job: never release stock for an order that was in fact paid. */
export async function reconcileExpiringPayments(
  db: Db,
  provider: PaymentProvider,
  now = new Date(),
): Promise<number> {
  if (!provider.lookupCheckout) return 0;
  const rows = await db
    .selectDistinct({ orderId: s.paymentAttempts.orderId })
    .from(s.paymentAttempts)
    .innerJoin(
      s.inventoryReservations,
      eq(s.inventoryReservations.orderId, s.paymentAttempts.orderId),
    )
    .where(
      and(
        eq(s.paymentAttempts.provider, provider.name),
        eq(s.paymentAttempts.status, "PENDING"),
        eq(s.inventoryReservations.status, "ACTIVE"),
        lte(s.inventoryReservations.expiresAt, now),
      ),
    )
    .limit(50);
  let applied = 0;
  for (const { orderId } of rows) {
    try {
      if ((await reconcilePendingPayment(db, provider, orderId)) === "APPLIED") applied++;
    } catch (err) {
      logger.error({ err, orderId }, "payment lookup failed");
    }
  }
  return applied;
}

// ------------------------------------------------------------------ status for the buyer's return page

export interface PaymentState {
  orderStatus: string;
  paymentStatus: string;
  attemptStatus: string | null;
}

/** Buyer-scoped read used by the polling endpoint. Authoritative state only: from our database. */
export async function getPaymentState(
  db: Db,
  buyerProfileId: string,
  orderId: string,
): Promise<PaymentState | null> {
  const [order] = await db
    .select()
    .from(s.orders)
    .where(and(eq(s.orders.id, orderId), eq(s.orders.buyerProfileId, buyerProfileId)));
  if (!order) return null;
  const [attempt] = await db
    .select({ status: s.paymentAttempts.status })
    .from(s.paymentAttempts)
    .where(eq(s.paymentAttempts.orderId, orderId))
    .orderBy(desc(s.paymentAttempts.createdAt))
    .limit(1);
  return {
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    attemptStatus: attempt?.status ?? null,
  };
}

export async function getAttemptByReference(db: Db, provider: string, reference: string) {
  const [row] = await db
    .select({ attempt: s.paymentAttempts, orderNumber: s.orders.orderNumber })
    .from(s.paymentAttempts)
    .innerJoin(s.orders, eq(s.paymentAttempts.orderId, s.orders.id))
    .where(
      and(
        eq(s.paymentAttempts.provider, provider),
        eq(s.paymentAttempts.providerReference, reference),
      ),
    );
  return row ?? null;
}
