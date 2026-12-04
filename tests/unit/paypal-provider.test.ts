import { describe, expect, it } from "vitest";
import { toPayPalValue } from "@/server/integrations/payment/paypal";
import {
  CheckoutApprovedEvent,
  IgnoredWebhookEvent,
  InvalidWebhookError,
} from "@/server/integrations/payment/types";
import { WEBHOOK_ID, captureResource, fakePayPal, paypalWebhook } from "../stubs/fake-paypal";

const request = {
  orderId: "11111111-1111-1111-1111-111111111111",
  orderNumber: 42,
  attemptId: "22222222-2222-2222-2222-222222222222",
  amount: "11.2",
  currency: "USD",
  description: "GrainHubb order GH-42",
  successUrl: "https://grainhubb.test/return?outcome=success",
  cancelUrl: "https://grainhubb.test/return?outcome=cancelled",
  idempotencyKey: "order-1:key-1",
};

describe("money formatting", () => {
  it("is exact to the cent and handles zero-decimal currencies", () => {
    expect(toPayPalValue("1250.5", "USD")).toBe("1250.50");
    expect(toPayPalValue("0.07", "usd")).toBe("0.07");
    expect(toPayPalValue("500", "JPY")).toBe("500");
  });
});

describe("createCheckout", () => {
  it("creates a CAPTURE order for exactly the fee, with the idempotency key and return URLs", async () => {
    const pp = fakePayPal();
    const session = await pp.provider.createCheckout(request);
    expect(session.providerReference).toMatch(/^PAYPAL-ORDER-/);
    expect(session.redirectUrl).toContain(`checkoutnow?token=${session.providerReference}`);

    const call = pp.requests.find((r) => r.path === "/v2/checkout/orders")!;
    expect(call.headers["paypal-request-id"]).toBe("order-1:key-1");
    expect(call.headers.authorization).toBe("Bearer A21-test-token");
    const body = JSON.parse(call.body);
    expect(body.intent).toBe("CAPTURE");
    expect(body.purchase_units).toHaveLength(1);
    expect(body.purchase_units[0]).toMatchObject({
      reference_id: request.orderId,
      custom_id: request.attemptId,
      amount: { currency_code: "USD", value: "11.20" },
    });
    expect(body.payment_source.paypal.experience_context).toMatchObject({
      return_url: request.successUrl,
      cancel_url: request.cancelUrl,
      shipping_preference: "NO_SHIPPING",
    });
  });

  it("reuses the access token between calls", async () => {
    const pp = fakePayPal();
    await pp.provider.createCheckout(request);
    await pp.provider.createCheckout({ ...request, idempotencyKey: "k2" });
    expect(pp.requests.filter((r) => r.path === "/v1/oauth2/token")).toHaveLength(1);
  });
});

describe("parseWebhook", () => {
  it("verifies with PayPal, passing the exact raw event and our webhook id", async () => {
    const pp = fakePayPal();
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource("ORDER-9", "11.20"));
    const event = await pp.provider.parseWebhook(wh.payload, wh.headers);
    expect(event).toMatchObject({
      id: wh.id,
      type: "payment.succeeded",
      providerReference: "ORDER-9",
      amount: "11.20",
      currency: "USD",
    });
    const verify = pp.requests.find(
      (r) => r.path === "/v1/notifications/verify-webhook-signature",
    )!;
    expect(verify.body).toContain(`"webhook_event":${wh.payload}}`);
    expect(JSON.parse(verify.body)).toMatchObject({
      webhook_id: WEBHOOK_ID,
      transmission_id: "tx-1",
      auth_algo: "SHA256withRSA",
    });
  });

  it("maps denied captures to failures and voided orders to cancellations", async () => {
    const pp = fakePayPal();
    const denied = paypalWebhook("PAYMENT.CAPTURE.DENIED", captureResource("ORDER-9", "11.20"));
    expect((await pp.provider.parseWebhook(denied.payload, denied.headers)).type).toBe(
      "payment.failed",
    );
    const voided = paypalWebhook("CHECKOUT.ORDER.VOIDED", {
      id: "ORDER-9",
      status: "VOIDED",
      purchase_units: [{ amount: { currency_code: "USD", value: "11.20" } }],
    });
    expect(await pp.provider.parseWebhook(voided.payload, voided.headers)).toMatchObject({
      type: "payment.cancelled",
      providerReference: "ORDER-9",
    });
  });

  it("an approved order asks the app to capture it", async () => {
    const pp = fakePayPal();
    const wh = paypalWebhook("CHECKOUT.ORDER.APPROVED", { id: "ORDER-7", status: "APPROVED" });
    const err = await Promise.resolve(pp.provider.parseWebhook(wh.payload, wh.headers)).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(CheckoutApprovedEvent);
    expect(err.providerReference).toBe("ORDER-7");
  });

  it("unrelated but verified events are ignored, not errors", async () => {
    const pp = fakePayPal();
    const wh = paypalWebhook("PAYMENT.CAPTURE.REFUNDED", captureResource("ORDER-9", "11.20"));
    await expect(pp.provider.parseWebhook(wh.payload, wh.headers)).rejects.toBeInstanceOf(
      IgnoredWebhookEvent,
    );
  });

  it("rejects missing headers and signatures PayPal does not confirm", async () => {
    const pp = fakePayPal();
    const wh = paypalWebhook("PAYMENT.CAPTURE.COMPLETED", captureResource("ORDER-9", "11.20"));
    await expect(pp.provider.parseWebhook(wh.payload, new Headers())).rejects.toMatchObject({
      reason: "MISSING_SIGNATURE",
    });

    const forged = fakePayPal({ verify: "FAILURE" });
    const err = await forged.provider.parseWebhook(wh.payload, wh.headers).catch((e) => e);
    expect(err).toBeInstanceOf(InvalidWebhookError);
    expect(err.reason).toBe("BAD_SIGNATURE");
  });
});

describe("lookupCheckout", () => {
  it("is not an outcome while the buyer has not approved", async () => {
    const pp = fakePayPal();
    pp.seed("ORDER-1", "PAYER_ACTION_REQUIRED", "11.20");
    expect(await pp.provider.lookupCheckout("ORDER-1")).toBeNull();
    expect(pp.requests.some((r) => r.path.endsWith("/capture"))).toBe(false);
  });

  it("captures an approved order, idempotently, and reports it paid with a stable event id", async () => {
    const pp = fakePayPal();
    pp.seed("ORDER-2", "APPROVED", "11.20");
    const event = await pp.provider.lookupCheckout("ORDER-2");
    expect(event).toMatchObject({
      id: "lookup:ORDER-2:payment.succeeded",
      type: "payment.succeeded",
      providerReference: "ORDER-2",
      amount: "11.20",
      currency: "USD",
    });
    const capture = pp.requests.find((r) => r.path.endsWith("/capture"))!;
    expect(capture.headers["paypal-request-id"]).toBe("capture:ORDER-2");

    // A second lookup does not capture again.
    expect((await pp.provider.lookupCheckout("ORDER-2"))?.id).toBe(
      "lookup:ORDER-2:payment.succeeded",
    );
    expect(pp.requests.filter((r) => r.path.endsWith("/capture"))).toHaveLength(1);
  });

  it("a pending capture waits for its webhook; a declined instrument is a failure", async () => {
    const pending = fakePayPal({ captureStatus: "PENDING" });
    pending.seed("ORDER-3", "APPROVED", "11.20");
    expect(await pending.provider.lookupCheckout("ORDER-3")).toBeNull();

    const declined = fakePayPal({ captureIssue: "INSTRUMENT_DECLINED" });
    declined.seed("ORDER-4", "APPROVED", "11.20");
    expect((await declined.provider.lookupCheckout("ORDER-4"))?.type).toBe("payment.failed");
  });

  it("a voided order is a cancellation", async () => {
    const pp = fakePayPal();
    pp.seed("ORDER-5", "VOIDED", "11.20");
    expect((await pp.provider.lookupCheckout("ORDER-5"))?.type).toBe("payment.cancelled");
  });
});

describe("refund", () => {
  it("refunds the capture behind the order, idempotently, in full or in part", async () => {
    const pp = fakePayPal();
    pp.seed("ORDER-6", "APPROVED", "11.20");
    await pp.provider.lookupCheckout("ORDER-6"); // captures

    const full = await pp.provider.refund({
      providerReference: "ORDER-6",
      currency: "USD",
      idempotencyKey: "refund:issue-1",
    });
    expect(full.status).toBe("COMPLETED");
    const call = pp.requests.find((r) => r.path.endsWith("/refund"))!;
    expect(call.path).toBe("/v2/payments/captures/CAPTURE-ORDER-6/refund");
    expect(call.headers["paypal-request-id"]).toBe("refund:issue-1");
    expect(JSON.parse(call.body).amount).toBeUndefined();

    await pp.provider.refund({
      providerReference: "ORDER-6",
      amount: "5",
      currency: "USD",
      idempotencyKey: "refund:issue-2",
    });
    const partial = pp.requests.filter((r) => r.path.endsWith("/refund"))[1];
    expect(JSON.parse(partial.body).amount).toEqual({ currency_code: "USD", value: "5.00" });
  });

  it("refuses an order that was never paid", async () => {
    const pp = fakePayPal();
    pp.seed("ORDER-8", "PAYER_ACTION_REQUIRED", "11.20");
    await expect(
      pp.provider.refund({ providerReference: "ORDER-8", currency: "USD", idempotencyKey: "k" }),
    ).rejects.toThrow(/never paid/);
  });
});
