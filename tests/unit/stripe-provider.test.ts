import { describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import {
  StripePaymentProvider,
  fromMinorUnits,
  toMinorUnits,
} from "@/server/integrations/payment/stripe";
import { IgnoredWebhookEvent, InvalidWebhookError } from "@/server/integrations/payment/types";

const SECRET = "whsec_test_secret";
const stripe = new Stripe("sk_test_dummy");
const NOW = 1_800_000_000_000;

function provider() {
  return new StripePaymentProvider(stripe, SECRET, () => NOW);
}

function signed(event: object, opts: { secret?: string; timestamp?: number } = {}) {
  const payload = JSON.stringify(event);
  const header = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: opts.secret ?? SECRET,
    timestamp: opts.timestamp ?? Math.floor(Date.now() / 1000),
  });
  return { payload, headers: new Headers({ "stripe-signature": header }) };
}

const session = (over: Record<string, unknown> = {}) => ({
  id: "cs_test_123",
  object: "checkout.session",
  amount_total: 150000,
  currency: "usd",
  payment_status: "paid",
  ...over,
});
const event = (type: string, obj: object, id = "evt_1") => ({
  id,
  object: "event",
  type,
  data: { object: obj },
});

describe("money conversion", () => {
  it("is exact to the cent and handles zero-decimal currencies", () => {
    expect(toMinorUnits("1250.50", "USD")).toBe(125050);
    expect(toMinorUnits("0.07", "usd")).toBe(7);
    expect(toMinorUnits("19.99", "USD")).toBe(1999);
    expect(toMinorUnits("500", "JPY")).toBe(500);
    expect(fromMinorUnits(125050, "USD")).toBe("1250.50");
    expect(fromMinorUnits(500, "JPY")).toBe("500");
  });
});

describe("createCheckout", () => {
  it("sends only the commodity total as one line item, with the idempotency key", async () => {
    const create = vi.fn().mockResolvedValue({
      id: "cs_test_abc",
      url: "https://checkout.stripe.com/c/pay/cs_test_abc",
    });
    const s = Object.assign(Object.create(stripe), {
      checkout: { sessions: { create } },
    }) as Stripe;
    const result = await new StripePaymentProvider(s, SECRET, () => NOW).createCheckout({
      orderId: "11111111-1111-4111-8111-111111111111",
      orderNumber: 1042,
      attemptId: "22222222-2222-4222-8222-222222222222",
      amount: "1500.00",
      currency: "USD",
      description: "GrainHubb order GH-1042",
      successUrl: "https://x.test/return?outcome=success",
      cancelUrl: "https://x.test/return?outcome=cancelled",
      idempotencyKey: "idem-key-1",
    });
    expect(result).toEqual({
      providerReference: "cs_test_abc",
      redirectUrl: "https://checkout.stripe.com/c/pay/cs_test_abc",
    });
    const [params, options] = create.mock.calls[0];
    expect(options).toEqual({ idempotencyKey: "idem-key-1" });
    expect(params.mode).toBe("payment");
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0].price_data).toMatchObject({ currency: "usd", unit_amount: 150000 });
    expect(JSON.stringify(params)).not.toMatch(/transport|freight|carrier/i);
    expect(params.success_url).toBe(
      "https://x.test/return?outcome=success&session_id={CHECKOUT_SESSION_ID}",
    );
    expect(params.metadata).toMatchObject({ orderId: "11111111-1111-4111-8111-111111111111" });
    // Stripe's minimum session lifetime is 30 minutes
    expect(params.expires_at - Math.floor(NOW / 1000)).toBeGreaterThanOrEqual(30 * 60);
  });

  it("fails loudly if Stripe returns no URL", async () => {
    const create = vi.fn().mockResolvedValue({ id: "cs_x", url: null });
    const s = Object.assign(Object.create(stripe), {
      checkout: { sessions: { create } },
    }) as Stripe;
    await expect(
      new StripePaymentProvider(s, SECRET).createCheckout({
        orderId: "o",
        orderNumber: 1,
        attemptId: "a",
        amount: "1.00",
        currency: "USD",
        description: "d",
        successUrl: "https://x.test?a=1",
        cancelUrl: "https://x.test",
        idempotencyKey: "k",
      }),
    ).rejects.toThrow(/checkout URL/);
  });
});

describe("parseWebhook", () => {
  it("a paid completed session is payment.succeeded with exact amount and currency", () => {
    const { payload, headers } = signed(event("checkout.session.completed", session()));
    expect(provider().parseWebhook(payload, headers)).toMatchObject({
      id: "evt_1",
      type: "payment.succeeded",
      providerReference: "cs_test_123",
      amount: "1500.00",
      currency: "USD",
    });
  });

  it("async payment success/failure and expiry map to our event types", () => {
    const map = (t: string) => {
      const { payload, headers } = signed(event(t, session({ payment_status: "unpaid" })));
      return provider().parseWebhook(payload, headers).type;
    };
    expect(map("checkout.session.async_payment_succeeded")).toBe("payment.succeeded");
    expect(map("checkout.session.async_payment_failed")).toBe("payment.failed");
    expect(map("checkout.session.expired")).toBe("payment.cancelled");
  });

  it("a completed-but-unpaid session (bank debit pending) is not money yet", () => {
    const { payload, headers } = signed(
      event("checkout.session.completed", session({ payment_status: "unpaid" })),
    );
    expect(() => provider().parseWebhook(payload, headers)).toThrow(IgnoredWebhookEvent);
  });

  it("unrelated but correctly signed events are ignored, not errors", () => {
    const { payload, headers } = signed(event("payment_intent.created", { id: "pi_1" }));
    expect(() => provider().parseWebhook(payload, headers)).toThrow(IgnoredWebhookEvent);
  });

  it("rejects missing, forged, tampered and stale signatures", () => {
    const good = signed(event("checkout.session.completed", session()));
    const bad = (fn: () => unknown) => expect(fn).toThrow(InvalidWebhookError);
    bad(() => provider().parseWebhook(good.payload, new Headers()));
    const forged = signed(event("checkout.session.completed", session()), {
      secret: "whsec_wrong",
    });
    bad(() => provider().parseWebhook(forged.payload, forged.headers));
    bad(() => provider().parseWebhook(good.payload.replace("150000", "100"), good.headers));
    const stale = signed(event("checkout.session.completed", session()), {
      timestamp: Math.floor(Date.now() / 1000) - 3600,
    });
    bad(() => provider().parseWebhook(stale.payload, stale.headers));
  });
});

describe("lookupCheckout (safety net for a late or missing webhook)", () => {
  const withSession = (obj: object) =>
    new StripePaymentProvider(
      Object.assign(Object.create(stripe), {
        checkout: { sessions: { retrieve: vi.fn().mockResolvedValue(obj) } },
      }) as Stripe,
      SECRET,
    );

  it("a paid, complete session is payment.succeeded with a stable event id", async () => {
    const p = withSession(session({ status: "complete" }));
    const a = await p.lookupCheckout("cs_test_123");
    expect(a).toMatchObject({
      type: "payment.succeeded",
      providerReference: "cs_test_123",
      amount: "1500.00",
      currency: "USD",
    });
    // same id on every lookup, so processing it twice is a recognised duplicate
    expect((await p.lookupCheckout("cs_test_123"))?.id).toBe(a?.id);
  });

  it("an expired session is a cancellation; an open or unpaid one is not an outcome yet", async () => {
    expect(
      (
        await withSession(session({ status: "expired", payment_status: "unpaid" })).lookupCheckout(
          "cs",
        )
      )?.type,
    ).toBe("payment.cancelled");
    expect(
      await withSession(session({ status: "open", payment_status: "unpaid" })).lookupCheckout("cs"),
    ).toBeNull();
    expect(
      await withSession(session({ status: "complete", payment_status: "unpaid" })).lookupCheckout(
        "cs",
      ),
    ).toBeNull();
  });
});

describe("refund", () => {
  it("refunds the payment intent behind the session, idempotently", async () => {
    const retrieve = vi.fn().mockResolvedValue({ id: "cs_test_123", payment_intent: "pi_999" });
    const create = vi.fn().mockResolvedValue({ id: "re_1", status: "succeeded" });
    const s = Object.assign(Object.create(stripe), {
      checkout: { sessions: { retrieve } },
      refunds: { create },
    }) as Stripe;
    const out = await new StripePaymentProvider(s, SECRET).refund({
      providerReference: "cs_test_123",
      currency: "USD",
      idempotencyKey: "refund:evt-row",
      reason: "seller asked",
    });
    expect(out).toEqual({ refundId: "re_1", status: "succeeded" });
    expect(create.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_999" });
    expect(create.mock.calls[0][0]).not.toHaveProperty("amount"); // full refund
    expect(create.mock.calls[0][1]).toEqual({ idempotencyKey: "refund:evt-row" });
  });

  it("supports a partial amount and refuses unpaid sessions", async () => {
    const create = vi.fn().mockResolvedValue({ id: "re_2", status: "pending" });
    const paid = Object.assign(Object.create(stripe), {
      checkout: {
        sessions: { retrieve: vi.fn().mockResolvedValue({ payment_intent: { id: "pi_1" } }) },
      },
      refunds: { create },
    }) as Stripe;
    await new StripePaymentProvider(paid, SECRET).refund({
      providerReference: "cs",
      currency: "USD",
      amount: "25.50",
      idempotencyKey: "k",
    });
    expect(create.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_1", amount: 2550 });

    const unpaid = Object.assign(Object.create(stripe), {
      checkout: { sessions: { retrieve: vi.fn().mockResolvedValue({ payment_intent: null }) } },
    }) as Stripe;
    await expect(
      new StripePaymentProvider(unpaid, SECRET).refund({
        providerReference: "cs",
        currency: "USD",
        idempotencyKey: "k",
      }),
    ).rejects.toThrow(/nothing to refund/);
  });
});
