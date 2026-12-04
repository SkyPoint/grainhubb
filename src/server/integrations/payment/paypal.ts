import { dec } from "@/lib/money/decimal";
import {
  CheckoutApprovedEvent,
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

export type PayPalEnvironment = "sandbox" | "live";

export interface PayPalConfig {
  clientId: string;
  clientSecret: string;
  /** The id PayPal shows for the webhook registered on /api/payments/webhook. */
  webhookId: string;
  environment: PayPalEnvironment;
}

const API_BASE: Record<PayPalEnvironment, string> = {
  sandbox: "https://api-m.sandbox.paypal.com",
  live: "https://api-m.paypal.com",
};

/** Currencies PayPal accepts only in whole units. */
const ZERO_DECIMAL = new Set(["HUF", "JPY", "TWD"]);

/** "1250.5" + "USD" -> "1250.50" (the string PayPal expects). Exact: no floating point. */
export function toPayPalValue(amount: string, currency: string): string {
  return dec(amount).toFixed(ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2);
}

/** PayPal's amount string normalised to our decimal string ("1250.5" -> "1250.50"). */
function fromPayPalValue(value: string, currency: string): string {
  return toPayPalValue(value, currency);
}

interface PayPalAmount {
  currency_code: string;
  value: string;
}
interface PayPalCapture {
  id: string;
  status: string;
  amount?: PayPalAmount;
  supplementary_data?: { related_ids?: { order_id?: string } };
}
interface PayPalOrder {
  id: string;
  status: string;
  links?: { href: string; rel: string }[];
  purchase_units?: { amount?: PayPalAmount; payments?: { captures?: PayPalCapture[] } }[];
}

export class PayPalApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
    public readonly issue: string | null,
  ) {
    super(`PayPal API error ${status}${issue ? ` (${issue})` : ""}`);
    this.name = "PayPalApiError";
  }
}

/**
 * PayPal Checkout (Orders v2, hosted approval page). The buyer is redirected to PayPal, approves
 * there, and the SERVER captures the money: an approved order is not paid until captured. Capture
 * happens in lookupCheckout, which the app already calls when the buyer returns, from the order
 * page, from the expiry job, and on the CHECKOUT.ORDER.APPROVED webhook - always only for an
 * attempt that is still PENDING in our database. Only the platform fee is ever sent.
 *
 *   providerReference = the PayPal order id
 *   events used       = CHECKOUT.ORDER.APPROVED (triggers capture), PAYMENT.CAPTURE.COMPLETED
 *                       (paid), PAYMENT.CAPTURE.DENIED / DECLINED (failed), CHECKOUT.ORDER.VOIDED
 *                       (cancelled). Everything else is acknowledged and ignored.
 */
export class PayPalPaymentProvider implements PaymentProvider {
  readonly name = "paypal";
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly config: PayPalConfig,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly now: () => number = () => Date.now(),
  ) {}

  private get base() {
    return API_BASE[this.config.environment];
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now() + 60_000) return this.token.value;
    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString(
      "base64",
    );
    const res = await this.fetchImpl(`${this.base}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new PayPalApiError(res.status, await res.text(), null);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: json.access_token, expiresAt: this.now() + json.expires_in * 1000 };
    return json.access_token;
  }

  private async call<T>(
    method: "GET" | "POST",
    path: string,
    opts: { body?: string; requestId?: string } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await this.accessToken()}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };
    // PayPal's idempotency key: a retried request with the same id returns the first result.
    if (opts.requestId) headers["PayPal-Request-Id"] = opts.requestId;
    const res = await this.fetchImpl(`${this.base}${path}`, {
      method,
      headers,
      body: opts.body,
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) {
      let issue: string | null = null;
      try {
        const parsed = JSON.parse(text) as { details?: { issue?: string }[]; name?: string };
        issue = parsed.details?.[0]?.issue ?? parsed.name ?? null;
      } catch {
        /* not JSON */
      }
      throw new PayPalApiError(res.status, text, issue);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
    const currency = request.currency.toUpperCase();
    const order = await this.call<PayPalOrder>("POST", "/v2/checkout/orders", {
      requestId: request.idempotencyKey,
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: request.orderId,
            custom_id: request.attemptId,
            invoice_id: request.attemptId,
            description: request.description.slice(0, 127),
            amount: { currency_code: currency, value: toPayPalValue(request.amount, currency) },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "GrainHubb",
              user_action: "PAY_NOW",
              shipping_preference: "NO_SHIPPING",
              return_url: request.successUrl,
              cancel_url: request.cancelUrl,
            },
          },
        },
      }),
    });
    const approve = order.links?.find((l) => l.rel === "payer-action" || l.rel === "approve");
    if (!approve) throw new Error("PayPal did not return an approval URL");
    return { providerReference: order.id, redirectUrl: approve.href };
  }

  /**
   * Verifies the webhook with PayPal's verify-webhook-signature API. The event is passed on as the
   * exact raw bytes PayPal sent (not re-serialised), so the signature check covers what we parse.
   */
  async parseWebhook(rawBody: string, headers: Headers): Promise<PaymentEvent> {
    const h = (name: string) => headers.get(name);
    const transmissionId = h("paypal-transmission-id");
    const transmissionTime = h("paypal-transmission-time");
    const transmissionSig = h("paypal-transmission-sig");
    const certUrl = h("paypal-cert-url");
    const authAlgo = h("paypal-auth-algo");
    if (!transmissionId || !transmissionTime || !transmissionSig || !certUrl || !authAlgo) {
      throw new InvalidWebhookError("MISSING_SIGNATURE");
    }

    let event: {
      id?: string;
      event_type?: string;
      resource?: PayPalCapture & PayPalOrder;
    };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new InvalidWebhookError("BAD_SHAPE");
    }

    const verifyBody =
      `{"auth_algo":${JSON.stringify(authAlgo)},` +
      `"cert_url":${JSON.stringify(certUrl)},` +
      `"transmission_id":${JSON.stringify(transmissionId)},` +
      `"transmission_sig":${JSON.stringify(transmissionSig)},` +
      `"transmission_time":${JSON.stringify(transmissionTime)},` +
      `"webhook_id":${JSON.stringify(this.config.webhookId)},` +
      `"webhook_event":${rawBody}}`;
    // A network or PayPal outage throws here (not InvalidWebhookError): the route answers 500 and
    // PayPal retries the delivery later.
    const verification = await this.call<{ verification_status: string }>(
      "POST",
      "/v1/notifications/verify-webhook-signature",
      { body: verifyBody },
    );
    if (verification.verification_status !== "SUCCESS") {
      throw new InvalidWebhookError("BAD_SIGNATURE");
    }

    const eventType = event.event_type ?? "";
    const resource = event.resource;
    if (!event.id || !resource) throw new InvalidWebhookError("BAD_SHAPE");

    if (eventType === "CHECKOUT.ORDER.APPROVED") {
      throw new CheckoutApprovedEvent(resource.id);
    }
    if (eventType === "CHECKOUT.ORDER.VOIDED") {
      const amount = resource.purchase_units?.[0]?.amount;
      if (!amount) throw new InvalidWebhookError("BAD_SHAPE");
      return {
        id: event.id,
        type: "payment.cancelled",
        providerReference: resource.id,
        amount: fromPayPalValue(amount.value, amount.currency_code),
        currency: amount.currency_code.toUpperCase(),
        raw: { id: event.id, type: eventType, orderId: resource.id },
      };
    }

    const type = mapCaptureEvent(eventType);
    if (!type) throw new IgnoredWebhookEvent(eventType);
    const orderId = resource.supplementary_data?.related_ids?.order_id;
    if (!orderId || !resource.amount) throw new InvalidWebhookError("BAD_SHAPE");
    const currency = resource.amount.currency_code.toUpperCase();
    return {
      id: event.id,
      type,
      providerReference: orderId,
      amount: fromPayPalValue(resource.amount.value, currency),
      currency,
      raw: { id: event.id, type: eventType, orderId, captureId: resource.id },
    };
  }

  /**
   * Asks PayPal how the order stands, capturing it if the buyer has approved it. Authoritative
   * (PayPal answering us with our credentials, not the browser). Returns null while the buyer has
   * not approved yet, or while a capture is still pending at PayPal (its webhook settles it).
   * The event id is fixed per order and outcome, so repeated lookups are recognised as duplicates.
   */
  async lookupCheckout(providerReference: string): Promise<PaymentEvent | null> {
    let order = await this.call<PayPalOrder>(
      "GET",
      `/v2/checkout/orders/${encodeURIComponent(providerReference)}`,
    );

    if (order.status === "APPROVED") {
      try {
        order = await this.call<PayPalOrder>(
          "POST",
          `/v2/checkout/orders/${encodeURIComponent(providerReference)}/capture`,
          { requestId: `capture:${providerReference}` },
        );
      } catch (err) {
        if (err instanceof PayPalApiError && err.issue === "INSTRUMENT_DECLINED") {
          // The buyer's funding source was refused; they can pick another one on PayPal.
          return this.lookupEvent(order, "payment.failed");
        }
        if (err instanceof PayPalApiError && err.issue === "ORDER_ALREADY_CAPTURED") {
          order = await this.call<PayPalOrder>(
            "GET",
            `/v2/checkout/orders/${encodeURIComponent(providerReference)}`,
          );
        } else {
          throw err;
        }
      }
    }

    if (order.status === "VOIDED") return this.lookupEvent(order, "payment.cancelled");
    if (order.status !== "COMPLETED") return null; // CREATED / PAYER_ACTION_REQUIRED / APPROVED

    const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
    if (!capture) return null;
    if (capture.status === "COMPLETED") return this.lookupEvent(order, "payment.succeeded");
    if (capture.status === "DECLINED" || capture.status === "FAILED") {
      return this.lookupEvent(order, "payment.failed");
    }
    return null; // PENDING (e.g. eCheck): PAYMENT.CAPTURE.COMPLETED arrives later
  }

  private lookupEvent(order: PayPalOrder, type: PaymentEventType): PaymentEvent {
    const unit = order.purchase_units?.[0];
    const amount = unit?.payments?.captures?.[0]?.amount ?? unit?.amount;
    if (!amount) throw new Error("PayPal returned an order without an amount");
    const currency = amount.currency_code.toUpperCase();
    return {
      id: `lookup:${order.id}:${type}`,
      type,
      providerReference: order.id,
      amount: fromPayPalValue(amount.value, currency),
      currency,
      raw: { source: "lookup", orderId: order.id, status: order.status },
    };
  }

  /** Refunds the capture behind a PayPal order (all of it, or `amount`). Idempotent per key. */
  async refund(request: RefundRequest): Promise<RefundResult> {
    const order = await this.call<PayPalOrder>(
      "GET",
      `/v2/checkout/orders/${encodeURIComponent(request.providerReference)}`,
    );
    const capture = order.purchase_units?.[0]?.payments?.captures?.find(
      (c) => c.status === "COMPLETED" || c.status === "PARTIALLY_REFUNDED",
    );
    if (!capture) throw new Error("This checkout was never paid, so there is nothing to refund");
    const currency = request.currency.toUpperCase();
    const refund = await this.call<{ id: string; status: string }>(
      "POST",
      `/v2/payments/captures/${encodeURIComponent(capture.id)}/refund`,
      {
        requestId: request.idempotencyKey,
        body: JSON.stringify({
          ...(request.amount
            ? {
                amount: { currency_code: currency, value: toPayPalValue(request.amount, currency) },
              }
            : {}),
          ...(request.reason ? { note_to_payer: request.reason.slice(0, 255) } : {}),
        }),
      },
    );
    return { refundId: refund.id, status: refund.status ?? "PENDING" };
  }
}

function mapCaptureEvent(eventType: string): PaymentEventType | null {
  switch (eventType) {
    case "PAYMENT.CAPTURE.COMPLETED":
      return "payment.succeeded";
    case "PAYMENT.CAPTURE.DENIED":
    case "PAYMENT.CAPTURE.DECLINED":
      return "payment.failed";
    default:
      return null;
  }
}
