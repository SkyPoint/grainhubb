import { randomBytes } from "node:crypto";
import {
  InvalidWebhookError,
  type CheckoutRequest,
  type CheckoutSession,
  type PaymentEvent,
  type PaymentEventType,
  type PaymentProvider,
  type RefundRequest,
  type RefundResult,
} from "./types";
import { signPayload, verifySignature } from "./signature";

export const SIGNATURE_HEADER = "x-grainhubb-signature";

/**
 * Development/demo provider. It behaves like a real hosted-checkout provider: it returns a
 * redirect URL, and the outcome arrives later as a SIGNED webhook (see /mock-pay/[reference]).
 * Never used in production unless PAYMENT_ALLOW_MOCK_IN_PRODUCTION=1.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";

  constructor(
    private readonly appUrl: string,
    private readonly webhookSecret: string,
  ) {}

  async createCheckout(_request: CheckoutRequest): Promise<CheckoutSession> {
    void _request;
    const providerReference = `mock_${randomBytes(18).toString("hex")}`;
    return { providerReference, redirectUrl: `${this.appUrl}/mock-pay/${providerReference}` };
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    return { refundId: `re_mock_${request.idempotencyKey.slice(0, 16)}`, status: "succeeded" };
  }

  parseWebhook(rawBody: string, headers: Headers): PaymentEvent {
    const check = verifySignature({
      secret: this.webhookSecret,
      rawBody,
      header: headers.get(SIGNATURE_HEADER),
    });
    if (!check.ok) throw new InvalidWebhookError(check.reason);

    let body: {
      id?: string;
      type?: string;
      data?: { reference?: string; amount?: string; currency?: string };
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new InvalidWebhookError("BAD_JSON");
    }
    const types: PaymentEventType[] = ["payment.succeeded", "payment.failed", "payment.cancelled"];
    if (
      !body.id ||
      !body.type ||
      !types.includes(body.type as PaymentEventType) ||
      !body.data?.reference ||
      !body.data.amount ||
      !body.data.currency
    ) {
      throw new InvalidWebhookError("BAD_SHAPE");
    }
    return {
      id: body.id,
      type: body.type as PaymentEventType,
      providerReference: body.data.reference,
      amount: body.data.amount,
      currency: body.data.currency,
      raw: body as Record<string, unknown>,
    };
  }
}

/** Builds a correctly signed mock event body + header (used by the hosted mock page and tests). */
export function buildMockWebhook(
  secret: string,
  event: {
    id?: string;
    type: PaymentEventType;
    reference: string;
    amount: string;
    currency: string;
  },
) {
  const body = JSON.stringify({
    id: event.id ?? `evt_${randomBytes(12).toString("hex")}`,
    type: event.type,
    data: { reference: event.reference, amount: event.amount, currency: event.currency },
  });
  return {
    body,
    headers: { [SIGNATURE_HEADER]: signPayload(secret, body), "content-type": "application/json" },
  };
}
