import Stripe from "stripe";
import { dec } from "@/lib/money/decimal";
import {
  IgnoredWebhookEvent,
  InvalidWebhookError,
  type CheckoutRequest,
  type CheckoutSession,
  type PaymentEvent,
  type PaymentEventType,
  type PaymentProvider,
  type RefundRequest,
  type RefundResult,
} from "./types";

/** Currencies Stripe counts in whole units rather than hundredths. */
const ZERO_DECIMAL = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

/** "1250.50" + "USD" -> 125050 (Stripe's smallest currency unit). Exact: no floating point. */
export function toMinorUnits(amount: string, currency: string): number {
  const factor = ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100;
  return dec(amount).times(factor).toDecimalPlaces(0).toNumber();
}

/** 125050 + "USD" -> "1250.50". */
export function fromMinorUnits(minor: number, currency: string): string {
  const zero = ZERO_DECIMAL.has(currency.toUpperCase());
  return dec(minor)
    .div(zero ? 1 : 100)
    .toFixed(zero ? 0 : 2);
}

/** Stripe requires hosted Checkout Sessions to live at least 30 minutes. */
const SESSION_MINUTES = 30;

/**
 * Stripe Checkout (hosted page). The buyer is redirected to Stripe, pays there, and the outcome
 * arrives as a signed webhook: the browser return is never trusted. Only the COMMODITY checkout
 * total is ever sent - there is no field for transportation.
 *
 *   providerReference = the Checkout Session id (cs_...)
 *   events used       = checkout.session.completed (paid), .async_payment_succeeded/_failed,
 *                       .expired. Everything else is acknowledged and ignored.
 */
export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe";

  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
    const currency = request.currency.toLowerCase();
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: request.orderId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency,
              unit_amount: toMinorUnits(request.amount, request.currency),
              product_data: { name: request.description },
            },
          },
        ],
        success_url: `${request.successUrl}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: request.cancelUrl,
        expires_at: Math.floor(this.now() / 1000) + SESSION_MINUTES * 60 + 30,
        metadata: {
          orderId: request.orderId,
          attemptId: request.attemptId,
          orderNumber: String(request.orderNumber ?? ""),
        },
        payment_intent_data: {
          description: request.description,
          metadata: { orderId: request.orderId, attemptId: request.attemptId },
        },
      },
      { idempotencyKey: request.idempotencyKey },
    );
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return { providerReference: session.id, redirectUrl: session.url };
  }

  parseWebhook(rawBody: string, headers: Headers): PaymentEvent {
    const signature = headers.get("stripe-signature");
    if (!signature) throw new InvalidWebhookError("MISSING_SIGNATURE");

    let event: Stripe.Event;
    try {
      // Verifies the HMAC over the exact raw bytes and rejects timestamps older than 5 minutes.
      event = this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    } catch {
      throw new InvalidWebhookError("BAD_SIGNATURE");
    }

    const type = mapType(event.type);
    if (!type) throw new IgnoredWebhookEvent(event.type);

    const session = event.data.object as Stripe.Checkout.Session;
    // A completed session whose payment is still processing (e.g. bank debit) is not money yet.
    if (event.type === "checkout.session.completed" && session.payment_status !== "paid") {
      throw new IgnoredWebhookEvent("checkout.session.completed:unpaid");
    }
    if (session.amount_total === null || session.amount_total === undefined || !session.currency) {
      throw new InvalidWebhookError("BAD_SHAPE");
    }
    const currency = session.currency.toUpperCase();
    return {
      id: event.id,
      type,
      providerReference: session.id,
      amount: fromMinorUnits(session.amount_total, currency),
      currency,
      raw: { id: event.id, type: event.type, sessionId: session.id },
    };
  }

  /**
   * Retrieves the Checkout Session from Stripe's API. Authoritative (it is Stripe answering us, not
   * the browser), so a paid session can be applied even if its webhook never arrives. The event id
   * is fixed per session and outcome, so repeated lookups are recognised as duplicates.
   */
  async lookupCheckout(providerReference: string): Promise<PaymentEvent | null> {
    const session = await this.stripe.checkout.sessions.retrieve(providerReference);
    const type: PaymentEventType | null =
      session.status === "complete" && session.payment_status === "paid"
        ? "payment.succeeded"
        : session.status === "expired"
          ? "payment.cancelled"
          : null;
    if (!type) return null;
    if (session.amount_total === null || session.amount_total === undefined || !session.currency) {
      throw new Error("Stripe returned a checkout session without an amount");
    }
    const currency = session.currency.toUpperCase();
    return {
      id: `lookup:${session.id}:${type}`,
      type,
      providerReference: session.id,
      amount: fromMinorUnits(session.amount_total, currency),
      currency,
      raw: { source: "lookup", sessionId: session.id, status: session.status },
    };
  }

  /** Refunds the full payment (or `amount`) behind a Checkout Session. Idempotent per request key. */
  async refund(request: RefundRequest): Promise<RefundResult> {
    const session = await this.stripe.checkout.sessions.retrieve(request.providerReference);
    const paymentIntent =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id;
    if (!paymentIntent)
      throw new Error("This checkout was never paid, so there is nothing to refund");
    const refund = await this.stripe.refunds.create(
      {
        payment_intent: paymentIntent,
        ...(request.amount ? { amount: toMinorUnits(request.amount, request.currency) } : {}),
        metadata: { reason: request.reason ?? "" },
      },
      { idempotencyKey: request.idempotencyKey },
    );
    return { refundId: refund.id, status: refund.status ?? "pending" };
  }
}

function mapType(stripeType: string): PaymentEventType | null {
  switch (stripeType) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return "payment.succeeded";
    case "checkout.session.async_payment_failed":
      return "payment.failed";
    case "checkout.session.expired":
      return "payment.cancelled";
    default:
      return null;
  }
}
