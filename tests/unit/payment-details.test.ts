import { describe, expect, it } from "vitest";
import {
  formatPaymentInstructions,
  isValidRoutingNumber,
  paymentDetailsSchema,
} from "@/features/orders/payment-details";

describe("routing number", () => {
  it("accepts a number with a valid ABA checksum and rejects the rest", () => {
    expect(isValidRoutingNumber("021000021")).toBe(true);
    expect(isValidRoutingNumber("021000022")).toBe(false); // checksum fails
    expect(isValidRoutingNumber("12345678")).toBe(false); // too short
    expect(isValidRoutingNumber("02100002a")).toBe(false); // not digits
  });
});

describe("payment details", () => {
  const bank = {
    method: "BANK_TRANSFER",
    accountName: "Hilde Farms",
    bankName: "First National Bank",
    accountType: "CHECKING",
    accountNumber: "12345678",
    routingNumber: "021000021",
  } as const;

  it("accepts valid bank details and formats one readable line per field", () => {
    const parsed = paymentDetailsSchema.parse({ ...bank, note: "Pay before pickup" });
    expect(formatPaymentInstructions(parsed).split("\n")).toEqual([
      "Pay by bank transfer (ACH or wire)",
      "Account holder: Hilde Farms",
      "Bank: First National Bank",
      "Account type: Checking",
      "Account number: 12345678",
      "Routing number: 021000021",
      "Note: Pay before pickup",
    ]);
  });

  it("rejects bad account and routing numbers and multi-line fields", () => {
    expect(paymentDetailsSchema.safeParse({ ...bank, accountNumber: "12ab" }).success).toBe(false);
    expect(paymentDetailsSchema.safeParse({ ...bank, routingNumber: "123456789" }).success).toBe(
      false,
    );
    expect(paymentDetailsSchema.safeParse({ ...bank, bankName: "A\nB Bank" }).success).toBe(false);
  });

  it("supports cheque and other methods and requires their fields", () => {
    const cheque = paymentDetailsSchema.parse({
      method: "CHEQUE",
      payableTo: "Hilde Farms",
      mailingAddress: "12 Main St, Culbertson, MT 59218",
    });
    expect(formatPaymentInstructions(cheque)).toContain("payable to: Hilde Farms");
    expect(paymentDetailsSchema.safeParse({ method: "CHEQUE", payableTo: "X" }).success).toBe(
      false,
    );
    expect(paymentDetailsSchema.safeParse({ method: "OTHER", details: "short" }).success).toBe(
      false,
    );
    expect(
      paymentDetailsSchema.safeParse({ method: "OTHER", details: "Zelle: seller@example.com" })
        .success,
    ).toBe(true);
  });
});
