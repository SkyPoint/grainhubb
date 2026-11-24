import { describe, expect, it } from "vitest";
import { bushelWeightLb, loadWeightLb, quoteTotal } from "@/lib/domain/freight";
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
