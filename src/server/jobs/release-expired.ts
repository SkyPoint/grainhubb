import "server-only";
import { db } from "../db";
import { sendQueuedEmailsSoon } from "../integrations/mailer";
import { getPaymentProvider } from "../integrations/payment";
import { logger } from "../logging/logger";
import { expireReservations } from "../services/orders";
import { reconcileExpiringPayments } from "../services/payments";

export interface ReleaseResult {
  expired: number;
  skipped: number;
  paidLate: number;
}

/**
 * Cancels unpaid orders whose reservation time ran out and puts the quantity back on sale. Before
 * releasing anything it asks the payment provider whether an expiring order was in fact paid (a
 * missed webhook), so a paid order is never cancelled. Idempotent and safe to run concurrently.
 */
export async function releaseExpiredReservations(): Promise<ReleaseResult> {
  let paidLate = 0;
  try {
    paidLate = await reconcileExpiringPayments(db, getPaymentProvider());
  } catch (err) {
    logger.error({ err }, "payment lookup before expiry failed");
  }
  const result = await expireReservations(db);
  if (result.expired > 0) logger.info(result, "expired reservations released");
  return { ...result, paidLate };
}

/** Runs at most this often per server instance when triggered by page loads. */
const MIN_INTERVAL_MS = 10_000;
let lastStartedAt = 0;
let inFlight: Promise<void> | null = null;

/**
 * Vercel has no every-minute scheduler on the free plan, so the release also runs when people use
 * the app: any page or action that shows or sells stock calls this first. It costs one cheap query
 * when nothing is due, is throttled per instance, and never throws into the caller. The cron
 * endpoint stays as an additional trigger.
 */
export async function releaseExpiredReservationsIfDue(): Promise<void> {
  if (inFlight) return inFlight;
  if (Date.now() - lastStartedAt < MIN_INTERVAL_MS) return;
  lastStartedAt = Date.now();
  inFlight = releaseExpiredReservations()
    .then((r) => {
      // Cancelling or late-confirming an order queues emails; a page load has no action to send
      // them, so send them now rather than leaving them for the next action or cron run.
      if (r.expired > 0 || r.paidLate > 0) sendQueuedEmailsSoon();
    })
    .catch((err) => {
      logger.error({ err }, "lazy reservation release failed");
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
