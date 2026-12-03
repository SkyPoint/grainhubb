import { describe, expect, it } from "vitest";
import {
  bushelWeightLb,
  isPerUnitQuote,
  loadWeightLb,
  quoteRateLabel,
  quoteTotal,
  quoteTotalLabel,
} from "@/lib/domain/freight";
import { bidFormSchema } from "@/features/bids/schemas";

const wheat = { commodity: "Wheat", quantity: "1000", unit: "BUSHEL" as const };

describe("quoteTotal", () => {
  it("flat rate is the total", () => {
    expect(quoteTotal("FLAT", 500, wheat).toString()).toBe("500");
  });
  it("converts per-bushel, per-ton and per-cwt using standard bushel weights", () => {
    expect(quoteTotal("PER_BUSHEL", 0.25, wheat).toString()).toBe("250");
    expect(quoteTotal("PER_TON", 20, wheat).toString()).toBe("600"); // 1000 bu x 60 lb = 30 t
    expect(quoteTotal("PER_CWT", 1.5, wheat).toString()).toBe("900");
  });
  it("hay is already in tons", () => {
    const hay = { commodity: "Alfalfa Hay", quantity: "40", unit: "TON" as const };
    expect(quoteTotal("PER_TON", 30, hay).toString()).toBe("1200");
    expect(loadWeightLb("Alfalfa Hay", "40", "TON").toString()).toBe("80000");
  });
  it("unknown commodities fall back to 56 lb per bushel", () => {
    expect(bushelWeightLb("Mystery grain")).toBe(56);
  });
});

describe("bid pricing input", () => {
  it("accepts a rate with a method, and still the plain flat amount", () => {
    expect(bidFormSchema.safeParse({ pricingMethod: "PER_TON", rate: 20 }).success).toBe(true);
    expect(bidFormSchema.safeParse({ quotedAmount: 850.5 }).success).toBe(true);
  });
  it("needs a rate or an amount, and rejects unknown methods", () => {
    expect(bidFormSchema.safeParse({}).success).toBe(false);
    expect(bidFormSchema.safeParse({ pricingMethod: "PER_MILE", rate: 2 }).success).toBe(false);
  });
});

describe("quote shown to the buyer", () => {
  it("shows the carrier's per-unit rate, not the load total", () => {
    const q = { quotedAmount: "3000.00", pricingMethod: "PER_BUSHEL" as const, rate: "3.2000" };
    expect(quoteRateLabel(q)).toBe("$3.20 / bushel");
    expect(isPerUnitQuote(q)).toBe(true);
    expect(quoteTotalLabel(q)).toBe("$3,000.00 total");
    expect(quoteRateLabel({ ...q, pricingMethod: "PER_TON", rate: "45.0000" })).toBe(
      "$45.00 / ton",
    );
    expect(quoteRateLabel({ ...q, pricingMethod: "PER_CWT", rate: "1.1250" })).toBe("$1.125 / cwt");
  });
  it("keeps fractions of a cent the carrier typed", () => {
    expect(
      quoteRateLabel({ quotedAmount: "42.50", pricingMethod: "PER_BUSHEL", rate: "0.0425" }),
    ).toBe("$0.0425 / bushel");
  });
  it("flat quotes and legacy rows without a rate show the total as a flat price", () => {
    const flat = { quotedAmount: "3000.00", pricingMethod: "FLAT" as const, rate: "3000.0000" };
    expect(quoteRateLabel(flat)).toBe("$3,000.00 flat");
    expect(isPerUnitQuote(flat)).toBe(false);
    expect(quoteRateLabel({ quotedAmount: "850.50", pricingMethod: "PER_TON", rate: null })).toBe(
      "$850.50 flat",
    );
    expect(quoteRateLabel({ quotedAmount: "850.50" })).toBe("$850.50 flat");
  });
});
