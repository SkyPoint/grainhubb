import { describe, expect, it } from "vitest";
import {
  addMonths,
  membershipState,
  perTonFee,
  resolveFeeTier,
  shortTons,
} from "@/lib/domain/pricing";

const SCHEDULE = { standardPerTon: "1.50", subscriberPerTon: "0.75", foundingPerTon: "0.75" };

describe("short tons", () => {
  it("converts bushels with the commodity's standard weight (2,000 lb per short ton)", () => {
    expect(shortTons("Corn", "1000", "BUSHEL")).toBe("28.000"); // 56 lb
    expect(shortTons("wheat", "1000", "BUSHEL")).toBe("30.000"); // 60 lb
    expect(shortTons("Oats", "1000", "BUSHEL")).toBe("16.000"); // 32 lb
    expect(shortTons("Mystery grain", "1000", "BUSHEL")).toBe("28.000"); // default 56 lb
  });

  it("uses the quantity as-is for listings sold by the ton (hay)", () => {
    expect(shortTons("Alfalfa hay", "12.5", "TON")).toBe("12.500");
  });
});

describe("per-ton fee", () => {
  it("multiplies tons by the rate, rounded to cents", () => {
    expect(perTonFee("28", "1.50")).toBe("42.00");
    expect(perTonFee("28", "0.75")).toBe("21.00");
    expect(perTonFee("1.333", "1.50")).toBe("2.00");
  });

  it("charges at least the card minimum for a tiny non-zero fee, and nothing at a $0 rate", () => {
    expect(perTonFee("0.028", "1.50")).toBe("0.50"); // 1 bushel of corn
    expect(perTonFee("28", "0")).toBe("0.00");
  });
});

describe("fee tier", () => {
  it("is the standard rate without a subscription", () => {
    expect(resolveFeeTier(SCHEDULE, { subscribed: false, founding: false })).toEqual({
      tier: "STANDARD",
      ratePerTon: "1.50",
    });
  });

  it("gives subscribers and founding members their rate", () => {
    expect(resolveFeeTier(SCHEDULE, { subscribed: true, founding: false }).tier).toBe("SUBSCRIBER");
    expect(resolveFeeTier(SCHEDULE, { subscribed: false, founding: true }).tier).toBe("FOUNDING");
  });

  it("picks the cheapest rate the buyer qualifies for", () => {
    const s = { ...SCHEDULE, foundingPerTon: "0" };
    expect(resolveFeeTier(s, { subscribed: true, founding: true })).toEqual({
      tier: "FOUNDING",
      ratePerTon: "0",
    });
    // An admin setting a founding rate above standard never makes founders pay more.
    const odd = { ...SCHEDULE, foundingPerTon: "2.00" };
    expect(resolveFeeTier(odd, { subscribed: false, founding: true }).tier).toBe("STANDARD");
  });
});

describe("membership state", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  it("is active only while a date is in the future", () => {
    expect(membershipState(null, now)).toEqual({ founding: false, subscribed: false });
    expect(
      membershipState(
        { foundingUntil: new Date("2027-01-01"), subscribedUntil: new Date("2026-11-01") },
        now,
      ),
    ).toEqual({ founding: true, subscribed: false });
  });

  it("adds calendar months, clamping to the end of a shorter month", () => {
    expect(addMonths(new Date("2026-11-28T10:00:00Z"), 3).toISOString()).toBe(
      "2027-02-28T10:00:00.000Z",
    );
    expect(addMonths(new Date("2027-01-31T00:00:00Z"), 1).toISOString()).toBe(
      "2027-02-28T00:00:00.000Z",
    );
  });
});
