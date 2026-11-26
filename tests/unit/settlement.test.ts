import { describe, expect, it } from "vitest";
import { settlementStage } from "@/lib/domain/settlement";

const at = new Date("2026-11-26T00:00:00Z");
const paid = {
  orderStatus: "PAID",
  paymentStatus: "SUCCEEDED",
  invoiceSentAt: null,
  buyerConfirmedPaidAt: null,
  sellerConfirmedPaidAt: null,
};

describe("settlement stage", () => {
  it("walks from awaiting invoice to settled as the two parties act", () => {
    expect(settlementStage(paid)).toBe("AWAITING_INVOICE");
    expect(settlementStage({ ...paid, invoiceSentAt: at })).toBe("INVOICE_SENT");
    expect(settlementStage({ ...paid, invoiceSentAt: at, buyerConfirmedPaidAt: at })).toBe(
      "BUYER_PAID",
    );
    expect(settlementStage({ ...paid, sellerConfirmedPaidAt: at })).toBe("SELLER_RECEIVED");
    expect(settlementStage({ ...paid, buyerConfirmedPaidAt: at, sellerConfirmedPaidAt: at })).toBe(
      "SETTLED",
    );
  });

  it("an unpaid or cancelled order never shows a settlement stage", () => {
    expect(
      settlementStage({ ...paid, orderStatus: "PENDING_PAYMENT", paymentStatus: "PENDING" }),
    ).toBe("FEE_UNPAID");
    expect(settlementStage({ ...paid, orderStatus: "CANCELLED", paymentStatus: "PENDING" })).toBe(
      "CANCELLED",
    );
  });
});
