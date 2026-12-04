/**
 * Payment adapter boundary. The marketplace core only knows this interface; a real provider
 * (PayPal or another) is a new file implementing it. The charge amount is ALWAYS the order's
 * platform_fee_amount. The commodity is settled off platform and transportation is never part of a payment request.
 */
export interface CheckoutRequest {
  orderId: string;
  orderNumber: number | null;
  attemptId: string;
  /** Decimal string, e.g. "1250.00". */
  amount: string;
  currency: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
}

export interface CheckoutSession {
  providerReference: string;
  /** Where to send the buyer to pay (provider-hosted page). */
  redirectUrl: string;
}

export type PaymentEventType = "payment.succeeded" | "payment.failed" | "payment.cancelled";

export interface PaymentEvent {
  /** Provider's unique event id: the idempotency key for webhook processing. */
  id: string;
  type: PaymentEventType;
  providerReference: string;
  amount: string;
  currency: string;
  raw: Record<string, unknown>;
}

export class InvalidWebhookError extends Error {
  constructor(
    public readonly reason: string,
    message = `Invalid webhook: ${reason}`,
  ) {
    super(message);
    this.name = "InvalidWebhookError";
  }
}

export interface RefundRequest {
  /** The provider reference of the payment being refunded (e.g. the PayPal order id). */
  providerReference: string;
  /** Omit to refund the whole payment. Decimal string. */
  amount?: string;
  currency: string;
  idempotencyKey: string;
  reason?: string;
}

export interface RefundResult {
  refundId: string;
  status: string;
}

/** Thrown for a correctly signed event we deliberately do not act on: acknowledge with 200. */
export class IgnoredWebhookEvent extends Error {
  constructor(public readonly eventType: string) {
    super(`Ignored webhook event: ${eventType}`);
    this.name = "IgnoredWebhookEvent";
  }
}

/**
 * Thrown for a correctly signed event saying the buyer approved a checkout that the server must
 * still capture (PayPal). The webhook route answers it by reconciling that checkout, which captures
 * it only if our attempt is still pending.
 */
export class CheckoutApprovedEvent extends IgnoredWebhookEvent {
  constructor(public readonly providerReference: string) {
    super("checkout.approved");
    this.name = "CheckoutApprovedEvent";
  }
}

export interface PaymentProvider {
  readonly name: string;
  createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  /**
   * Verifies the signature and returns a normalized event. Throws InvalidWebhookError. May be
   * async: PayPal verifies signatures through its API.
   */
  parseWebhook(rawBody: string, headers: Headers): PaymentEvent | Promise<PaymentEvent>;
  /** Sends money back to the buyer. Only the platform account can do this. */
  refund(request: RefundRequest): Promise<RefundResult>;
  /**
   * Asks the provider directly (server to server, with our secret key) how a checkout ended,
   * capturing an approved payment where the provider needs that (PayPal). Returns null while it is
   * still open. The safety net for a late or missing webhook; optional
   * because a provider that reports synchronously (the mock) never needs it.
   */
  lookupCheckout?(providerReference: string): Promise<PaymentEvent | null>;
}
