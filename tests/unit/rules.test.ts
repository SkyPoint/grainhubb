import { describe, expect, it } from "vitest";
import {
  calculateCheckout,
  canBidOnOrder,
  planListingCancellation,
  canModifyBid,
  canWithdrawBid,
  isOpenForFreight,
  canReview,
  summarizeRatings,
  validateOffer,
  validatePurchase,
} from "@/lib/domain/rules";
import { canAccessPath, roleForPath } from "@/lib/permissions/roles";

const listing = {
  status: "ACTIVE" as const,
  total: "1000.000",
  available: "1000.000",
  reserved: "0.000",
  sold: "0.000",
  askingPricePerBushel: "5.0000",
};

describe("checkout calculation", () => {
  it("is quantity x price with no platform fee by default", () => {
    expect(calculateCheckout("1000", "5.25")).toEqual({
      commodityTotal: "5250.00",
      platformFeeAmount: "0.00",
      checkoutTotal: "5250.00",
    });
  });

  it("adds the platform fee to the grain total, rounded to cents", () => {
    expect(calculateCheckout("333.333", "4.1234", "34.36")).toEqual({
      commodityTotal: "1374.47",
      platformFeeAmount: "34.36",
      checkoutTotal: "1408.83",
    });
  });

  it("has no transportation input at all", () => {
    expect(calculateCheckout.length).toBeLessThanOrEqual(3);
  });
});

describe("purchase and offer validation", () => {
  it("allows partial purchases up to the available quantity", () => {
    expect(validatePurchase(listing, "250").ok).toBe(true);
    expect(validatePurchase(listing, "1000").ok).toBe(true);
  });

  it("rejects over-quantity, zero quantity and unavailable listings", () => {
    expect(validatePurchase(listing, "1000.001")).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_QUANTITY",
    });
    expect(validatePurchase(listing, "0")).toMatchObject({ ok: false, code: "INVALID_QUANTITY" });
    expect(validatePurchase({ ...listing, status: "CANCELLED" }, "1")).toMatchObject({
      ok: false,
      code: "LISTING_UNAVAILABLE",
    });
  });

  it("requires offers to be strictly below asking price", () => {
    expect(validateOffer(listing, "4.90", "100").ok).toBe(true);
    expect(validateOffer(listing, "5.00", "100")).toMatchObject({
      ok: false,
      code: "OFFER_NOT_BELOW_ASKING",
    });
    expect(validateOffer(listing, "6", "100")).toMatchObject({ ok: false });
    expect(validateOffer(listing, "4.90", "5000")).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_QUANTITY",
    });
  });
});

describe("listing cancellation (only the unpurchased portion)", () => {
  it("cancels the whole listing when nothing is purchased or reserved", () => {
    expect(planListingCancellation(listing)).toEqual({ ok: true, kind: "FULL" });
  });

  it("cancels only the remainder once bushels are reserved or sold", () => {
    expect(
      planListingCancellation({ ...listing, available: "900.000", reserved: "100.000" }),
    ).toEqual({ ok: true, kind: "REMAINDER" });
    expect(
      planListingCancellation({
        ...listing,
        status: "PARTIALLY_SOLD",
        available: "900.000",
        sold: "100.000",
      }),
    ).toEqual({ ok: true, kind: "REMAINDER" });
  });

  it("refuses when nothing unpurchased is left, or it is already closed/sold/cancelled", () => {
    expect(
      planListingCancellation({ ...listing, available: "0.000", reserved: "1000.000" }),
    ).toMatchObject({ ok: false, code: "NOTHING_UNPURCHASED" });
    expect(planListingCancellation({ ...listing, salesClosed: true })).toMatchObject({ ok: false });
    expect(planListingCancellation({ ...listing, status: "SOLD" })).toMatchObject({ ok: false });
    expect(planListingCancellation({ ...listing, status: "CANCELLED" })).toMatchObject({
      ok: false,
    });
  });
});

describe("seller minimum purchase", () => {
  const withMin = { ...listing, minPurchaseQuantity: "200.000" };

  it("rejects purchases below the minimum", () => {
    expect(validatePurchase(withMin, "199.999")).toMatchObject({
      ok: false,
      code: "BELOW_MINIMUM",
    });
    expect(validatePurchase(withMin, "200").ok).toBe(true);
    expect(validatePurchase(withMin, "1000").ok).toBe(true);
  });

  it("always lets a buyer take everything that is left, even below the minimum", () => {
    expect(validatePurchase({ ...withMin, available: "150.000" }, "150").ok).toBe(true);
    expect(validatePurchase({ ...withMin, available: "150.000" }, "100")).toMatchObject({
      ok: false,
      code: "BELOW_MINIMUM",
    });
  });

  it("applies to offers too", () => {
    expect(validateOffer(withMin, "4.50", "100")).toMatchObject({
      ok: false,
      code: "BELOW_MINIMUM",
    });
    expect(validateOffer(withMin, "4.50", "300").ok).toBe(true);
  });

  it("no minimum means no restriction", () => {
    expect(validatePurchase({ ...listing, minPurchaseQuantity: null }, "0.001").ok).toBe(true);
  });
});

describe("transportation bids (client rule: only after the purchase)", () => {
  const openLoad = {
    orderStatus: "PAID" as const,
    freightRequestedAt: new Date(),
    selectedTransportationBidId: null,
  };

  it("a load is open only when paid, with a destination, and no carrier chosen", () => {
    expect(isOpenForFreight(openLoad)).toBe(true);
    expect(isOpenForFreight({ ...openLoad, orderStatus: "PENDING_PAYMENT" })).toBe(false);
    expect(isOpenForFreight({ ...openLoad, orderStatus: "CANCELLED" })).toBe(false);
    expect(isOpenForFreight({ ...openLoad, freightRequestedAt: null })).toBe(false);
    expect(isOpenForFreight({ ...openLoad, selectedTransportationBidId: "b1" })).toBe(false);
  });

  it("allows bids only on open loads", () => {
    expect(canBidOnOrder(openLoad).ok).toBe(true);
    expect(canBidOnOrder({ ...openLoad, orderStatus: "PENDING_PAYMENT" })).toMatchObject({
      ok: false,
      code: "LOAD_NOT_OPEN",
    });
    expect(canBidOnOrder({ ...openLoad, freightRequestedAt: null }).ok).toBe(false);
    expect(canBidOnOrder({ ...openLoad, selectedTransportationBidId: "b1" })).toMatchObject({
      ok: false,
      code: "LOAD_AWARDED",
    });
  });

  it("locks selected and closed bids against edit/withdraw", () => {
    expect(canModifyBid({ status: "ACTIVE" }, openLoad).ok).toBe(true);
    expect(canModifyBid({ status: "SELECTED" }, openLoad)).toMatchObject({
      ok: false,
      code: "BID_LOCKED",
    });
    expect(canModifyBid({ status: "WITHDRAWN" }, openLoad)).toMatchObject({ ok: false });
    expect(canModifyBid({ status: "NOT_SELECTED" }, openLoad)).toMatchObject({ ok: false });
    expect(
      canModifyBid({ status: "ACTIVE" }, { ...openLoad, selectedTransportationBidId: "b1" }).ok,
    ).toBe(false);
    expect(canWithdrawBid({ status: "NOT_SELECTED" }).ok).toBe(false);
  });
});

describe("review eligibility", () => {
  const base = {
    order: {
      orderStatus: "COMPLETED" as const,
      buyerProfileId: "b1",
      selectedTransportationBidId: "bid1",
    },
    reviewerBuyerProfileId: "b1",
    targetType: "FARMER" as const,
    alreadyReviewed: false,
  };

  it("allows the buyer to review after completion", () => {
    expect(canReview(base).ok).toBe(true);
    expect(canReview({ ...base, targetType: "TRANSPORT_COMPANY" }).ok).toBe(true);
  });

  it("rejects pre-completion, other buyers and duplicates", () => {
    expect(
      canReview({ ...base, order: { ...base.order, orderStatus: "PENDING_PAYMENT" } }),
    ).toMatchObject({
      code: "NOT_COMPLETED",
    });
    expect(canReview({ ...base, reviewerBuyerProfileId: "other" })).toMatchObject({
      code: "NOT_BUYER",
    });
    expect(canReview({ ...base, alreadyReviewed: true })).toMatchObject({
      code: "DUPLICATE_REVIEW",
    });
  });

  it("cannot review a transport company when none was selected", () => {
    const noTransport = { ...base.order, selectedTransportationBidId: null };
    expect(
      canReview({ ...base, order: noTransport, targetType: "TRANSPORT_COMPANY" }),
    ).toMatchObject({
      code: "NO_TRANSPORT",
    });
    expect(canReview({ ...base, order: noTransport, targetType: "FARMER" }).ok).toBe(true);
  });

  it("ignores hidden or removed reviews in rating summaries", () => {
    expect(
      summarizeRatings([
        { rating: 5, moderationStatus: "VISIBLE" },
        { rating: 4, moderationStatus: "VISIBLE" },
        { rating: 1, moderationStatus: "HIDDEN" },
      ]),
    ).toEqual({ average: "4.50", count: 2 });
    expect(summarizeRatings([])).toEqual({ average: null, count: 0 });
  });
});

describe("role path permissions", () => {
  it("maps paths to owning roles", () => {
    expect(roleForPath("/farmer/listings/new")).toBe("FARMER");
    expect(roleForPath("/admin")).toBe("ADMIN");
    expect(roleForPath("/account/profile")).toBeNull();
    expect(roleForPath("/farmers-market")).toBeNull();
  });

  it("denies cross-role access", () => {
    expect(canAccessPath("BUYER", "/farmer/dashboard")).toBe(false);
    expect(canAccessPath("TRANSPORT", "/admin/users")).toBe(false);
    expect(canAccessPath("BUYER", "/buyer/marketplace")).toBe(true);
    expect(canAccessPath("BUYER", "/account/profile")).toBe(true);
  });
});
