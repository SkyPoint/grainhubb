import { describe, expect, it } from "vitest";
import { bidFormSchema, myBidsQuerySchema } from "@/features/bids/schemas";
import { canWithdrawBid } from "@/lib/domain/rules";

describe("bidFormSchema", () => {
  it("accepts a whole-load bid", () => {
    const r = bidFormSchema.parse({ quotedAmount: 850.5 });
    expect(r.quotedAmount).toBe(850.5);
    expect(r.notes).toBeUndefined();
  });

  it("trims notes", () => {
    expect(bidFormSchema.parse({ quotedAmount: 400, notes: " ok " }).notes).toBe("ok");
  });

  it("rejects zero/negative or over-precise amounts", () => {
    expect(bidFormSchema.safeParse({ quotedAmount: 0 }).success).toBe(false);
    expect(bidFormSchema.safeParse({ quotedAmount: -10 }).success).toBe(false);
    expect(bidFormSchema.safeParse({ quotedAmount: 10.999 }).success).toBe(false);
    expect(bidFormSchema.safeParse({ quotedAmount: "100" }).success).toBe(false);
  });

  it("rejects oversized notes", () => {
    expect(bidFormSchema.safeParse({ quotedAmount: 10, notes: "x".repeat(501) }).success).toBe(
      false,
    );
  });

  it("has no distance/mileage inputs (the carrier sets the price, only choosing how to state it)", () => {
    expect(Object.keys(bidFormSchema.shape).sort()).toEqual([
      "notes",
      "pricingMethod",
      "quotedAmount",
      "rate",
    ]);
  });
});

describe("canWithdrawBid", () => {
  it("allows active bids only", () => {
    expect(canWithdrawBid({ status: "ACTIVE" }).ok).toBe(true);
    expect(canWithdrawBid({ status: "SELECTED" })).toMatchObject({ ok: false, code: "BID_LOCKED" });
    expect(canWithdrawBid({ status: "WITHDRAWN" })).toMatchObject({ ok: false });
  });
});

describe("myBidsQuerySchema", () => {
  it("falls back safely", () => {
    expect(myBidsQuerySchema.parse({ status: "bogus", page: "0" })).toMatchObject({
      status: undefined,
      page: 1,
    });
  });
});
