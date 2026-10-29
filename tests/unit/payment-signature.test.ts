import { describe, expect, it } from "vitest";
import { signPayload, verifySignature } from "@/server/integrations/payment/signature";
import {
  buildMockWebhook,
  MockPaymentProvider,
  SIGNATURE_HEADER,
} from "@/server/integrations/payment/mock";
import { InvalidWebhookError } from "@/server/integrations/payment/types";
import { toTransportLoadView } from "@/server/services/transport-selection";

const SECRET = "test-webhook-secret";
const NOW = 1_800_000_000;

describe("webhook signature", () => {
  it("accepts a correctly signed body", () => {
    const header = signPayload(SECRET, '{"a":1}', NOW);
    expect(
      verifySignature({ secret: SECRET, rawBody: '{"a":1}', header, nowSeconds: NOW }),
    ).toEqual({ ok: true });
  });

  it("rejects a tampered body, wrong secret, and missing/malformed headers", () => {
    const header = signPayload(SECRET, '{"amount":"10.00"}', NOW);
    const verify = (over: object) =>
      verifySignature({
        secret: SECRET,
        rawBody: '{"amount":"10.00"}',
        header,
        nowSeconds: NOW,
        ...over,
      });
    expect(verify({ rawBody: '{"amount":"0.01"}' })).toMatchObject({
      ok: false,
      reason: "MISMATCH",
    });
    expect(verify({ secret: "other" })).toMatchObject({ ok: false, reason: "MISMATCH" });
    expect(verify({ header: null })).toMatchObject({ ok: false, reason: "MISSING" });
    expect(verify({ header: "garbage" })).toMatchObject({ ok: false, reason: "MALFORMED" });
    expect(verify({ header: `t=${NOW},v1=abc` })).toMatchObject({ ok: false, reason: "MALFORMED" });
  });

  it("rejects stale (replayed) requests outside the tolerance window", () => {
    const header = signPayload(SECRET, "{}", NOW - 3600);
    expect(
      verifySignature({ secret: SECRET, rawBody: "{}", header, nowSeconds: NOW }),
    ).toMatchObject({
      ok: false,
      reason: "STALE",
    });
    // The timestamp is part of the signed data: changing it breaks the signature.
    const forged = header.replace(/t=\d+/, `t=${NOW}`);
    expect(
      verifySignature({ secret: SECRET, rawBody: "{}", header: forged, nowSeconds: NOW }),
    ).toMatchObject({
      ok: false,
      reason: "MISMATCH",
    });
  });
});

describe("MockPaymentProvider", () => {
  const provider = new MockPaymentProvider("http://localhost:3000", SECRET);

  it("returns an unguessable reference and a hosted-page url", async () => {
    const a = await provider.createCheckout({} as never);
    const b = await provider.createCheckout({} as never);
    expect(a.providerReference).toMatch(/^mock_[0-9a-f]{36}$/);
    expect(a.providerReference).not.toBe(b.providerReference);
    expect(a.redirectUrl).toBe(`http://localhost:3000/mock-pay/${a.providerReference}`);
  });

  it("parses a signed event into a normalized PaymentEvent", () => {
    const { body, headers } = buildMockWebhook(SECRET, {
      id: "evt_1",
      type: "payment.succeeded",
      reference: "mock_x",
      amount: "125.00",
      currency: "USD",
    });
    const ev = provider.parseWebhook(body, new Headers(headers));
    expect(ev).toMatchObject({
      id: "evt_1",
      type: "payment.succeeded",
      providerReference: "mock_x",
      amount: "125.00",
    });
  });

  it("refuses unsigned, wrongly signed and malformed events", () => {
    const { body } = buildMockWebhook(SECRET, {
      type: "payment.succeeded",
      reference: "r",
      amount: "1",
      currency: "USD",
    });
    expect(() => provider.parseWebhook(body, new Headers())).toThrowError(InvalidWebhookError);
    const bad = buildMockWebhook("wrong-secret", {
      type: "payment.succeeded",
      reference: "r",
      amount: "1",
      currency: "USD",
    });
    expect(() => provider.parseWebhook(bad.body, new Headers(bad.headers))).toThrowError(
      /MISMATCH/,
    );

    const notJson = "not json";
    const h = new Headers({ [SIGNATURE_HEADER]: signPayload(SECRET, notJson) });
    expect(() => provider.parseWebhook(notJson, h)).toThrowError(/BAD_JSON/);
    const shape = JSON.stringify({ id: "e", type: "payment.refunded", data: {} });
    const h2 = new Headers({ [SIGNATURE_HEADER]: signPayload(SECRET, shape) });
    expect(() => provider.parseWebhook(shape, h2)).toThrowError(/BAD_SHAPE/);
  });
});

describe("carrier privacy: toTransportLoadView", () => {
  const row = {
    orderId: "o1",
    orderNumber: 1001,
    paymentStatus: "SUCCEEDED",
    quantity: "500.000",
    quotedAmount: "900.00",
    bidNotes: null,
    commodityType: "Corn",
    gradeQuality: "No. 2",
    location: "Ames, IA",
    pickupAvailability: "Weekdays",
    farmerName: "Jim Hartley",
    farmName: "Hartley Family Farms",
    farmerPhone: "515-555-0142",
    farmerAddress: "12 County Rd",
    farmerCity: "Ames",
    farmerState: "IA",
    buyerName: "Maria Lopez",
    buyerCompany: "Lopez Feed",
    buyerPhone: "402-555-0178",
    deliveryAddressLine: "88 Elevator Rd",
    deliveryCity: "Omaha",
    deliveryState: "NE",
    deliveryPostalCode: "68102",
    selectedAt: new Date(),
  };

  it("shares the buyer's name and phone, and the farmer's contact, once selected and paid", () => {
    const v = toTransportLoadView(row);
    expect(v.buyer).toEqual({ name: "Maria Lopez", company: "Lopez Feed", phone: "402-555-0178" });
    expect(v.farmer).toMatchObject({
      name: "Jim Hartley",
      phone: "515-555-0142",
      addressLine: "12 County Rd",
    });
  });

  it("shares the full delivery address with the selected carrier", () => {
    expect(toTransportLoadView(row).destination).toEqual({
      addressLine: "88 Elevator Rd",
      city: "Omaha",
      state: "NE",
      postalCode: "68102",
    });
  });

  it("defence in depth: never includes the buyer when payment is not confirmed", () => {
    const v = toTransportLoadView({ ...row, paymentStatus: "PENDING" });
    expect(v.buyer).toBeNull();
    expect(v.destination.addressLine).toBeNull();
    expect(JSON.stringify(v)).not.toMatch(/Maria|402-555|Lopez|Elevator Rd/);
  });

  it("never carries emails, payment amounts, provider data or delivery state", () => {
    const keys = Object.keys(toTransportLoadView(row));
    expect(keys.sort()).toEqual(
      [
        "bidNotes",
        "buyer",
        "destination",
        "farmer",
        "listing",
        "orderId",
        "orderNumber",
        "quantity",
        "quotedAmount",
        "selectedAt",
      ].sort(),
    );
    const text = JSON.stringify(toTransportLoadView(row));
    expect(text).not.toMatch(/@|checkout|platformFee|providerReference|delivery/i);
  });
});
