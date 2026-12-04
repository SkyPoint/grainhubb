import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { sendQueuedEmailsSoon } from "@/server/integrations/mailer";
import { logger } from "@/server/logging/logger";
import {
  CheckoutApprovedEvent,
  getPaymentProvider,
  IgnoredWebhookEvent,
  InvalidWebhookError,
} from "@/server/integrations/payment";
import {
  getAttemptByReference,
  processPaymentEvent,
  reconcilePendingPayment,
} from "@/server/services/payments";
import { clientIp, enforceRateLimit } from "@/server/security/rate-limit";
import { RateLimitError } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * Provider -> GrainHubb callback. This is the ONLY place a payment can be marked successful.
 *  - the raw body is read untouched (the signature covers the exact bytes);
 *  - an invalid or stale signature gets a bare 400 and nothing is processed;
 *  - redelivered events are acknowledged (200) without being applied twice;
 *  - an unexpected failure returns 500 so the provider retries later.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit("webhook", `ip:${await clientIp()}`);
  } catch (err) {
    if (err instanceof RateLimitError)
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    throw err;
  }

  const rawBody = await request.text();
  let provider;
  try {
    provider = getPaymentProvider();
  } catch (err) {
    logger.error({ err }, "payment provider misconfigured");
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }

  let event;
  try {
    event = await provider.parseWebhook(rawBody, request.headers);
  } catch (err) {
    if (err instanceof InvalidWebhookError) {
      logger.warn({ reason: err.reason }, "rejected payment webhook");
      return NextResponse.json({ error: "invalid_webhook" }, { status: 400 });
    }
    if (err instanceof CheckoutApprovedEvent) {
      // The buyer approved on PayPal: capture now (only if our attempt is still pending), so the
      // order is paid even if the buyer never comes back to the site.
      try {
        const found = await getAttemptByReference(db, provider.name, err.providerReference);
        const outcome = found
          ? await reconcilePendingPayment(db, provider, found.attempt.orderId)
          : "UNKNOWN_REFERENCE";
        sendQueuedEmailsSoon();
        return NextResponse.json({ received: true, outcome: outcome ?? "PENDING" });
      } catch (captureErr) {
        logger.error({ err: captureErr }, "capturing an approved payment failed");
        return NextResponse.json({ error: "processing_failed" }, { status: 500 });
      }
    }
    if (err instanceof IgnoredWebhookEvent) {
      // Correctly signed, just not something we act on (providers send many event types).
      return NextResponse.json({ received: true, outcome: "IGNORED" });
    }
    throw err;
  }

  try {
    const outcome = await processPaymentEvent(db, provider.name, event);
    sendQueuedEmailsSoon();
    return NextResponse.json({ received: true, outcome });
  } catch (err) {
    logger.error({ err, eventId: event.id }, "payment webhook processing failed");
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
