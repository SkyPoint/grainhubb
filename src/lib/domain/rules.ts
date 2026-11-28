import type {
  BidStatus,
  ListingStatus,
  ModerationStatus,
  OrderStatus,
  ReviewTargetType,
} from "../constants/enums";
import { dec, toMoney, type DecimalInput } from "../money/decimal";
import { isOpenForSale, type Inventory } from "./inventory";

export type RuleResult = { ok: true } | { ok: false; code: string; message: string };
const ok: RuleResult = { ok: true };
const fail = (code: string, message: string): RuleResult => ({ ok: false, code, message });

// ---------------------------------------------------------------- checkout

export interface CheckoutAmounts {
  commodityTotal: string;
  platformFeeAmount: string;
  checkoutTotal: string;
}

/**
 * SRS 12.8: Checkout Total = Commodity Amount + Platform Fee. Transportation is deliberately not an
 * input: it can never become part of the GrainHubb payment request. The fee is per short ton and
 * depends on the buyer's plan (see lib/domain/pricing), so it is passed in already calculated.
 */
export function calculateCheckout(
  quantity: DecimalInput,
  pricePerBushel: DecimalInput,
  platformFeeAmount: DecimalInput = 0,
): CheckoutAmounts {
  const commodity = dec(quantity).times(pricePerBushel).toDecimalPlaces(2);
  const fee = dec(platformFeeAmount).toDecimalPlaces(2);
  return {
    commodityTotal: toMoney(commodity),
    platformFeeAmount: toMoney(fee),
    checkoutTotal: toMoney(commodity.plus(fee)),
  };
}

// ---------------------------------------------------------------- purchases and offers

export function validatePurchase(
  listing: { status: ListingStatus; minPurchaseQuantity?: string | null } & Inventory,
  requestedQuantity: DecimalInput,
): RuleResult {
  if (!dec(requestedQuantity).isFinite() || dec(requestedQuantity).lte(0)) {
    return fail("INVALID_QUANTITY", "Quantity must be greater than zero");
  }
  if (!isOpenForSale(listing.status, listing)) {
    return fail("LISTING_UNAVAILABLE", "This listing is no longer available");
  }
  if (dec(requestedQuantity).gt(listing.available)) {
    return fail("INSUFFICIENT_QUANTITY", "Requested quantity exceeds available stock");
  }
  // Seller-set minimum per purchase. The last remaining stock can always be bought whole, so a
  // small tail never becomes unsellable.
  if (
    listing.minPurchaseQuantity &&
    dec(requestedQuantity).lt(listing.minPurchaseQuantity) &&
    !dec(requestedQuantity).eq(listing.available)
  ) {
    return fail(
      "BELOW_MINIMUM",
      `The seller requires a minimum purchase of ${dec(listing.minPurchaseQuantity).toDecimalPlaces(3).toString()} bushels`,
    );
  }
  return ok;
}

/** Offers must be strictly below the asking price (SRS 7.2). */
export function validateOffer(
  listing: {
    status: ListingStatus;
    askingPricePerBushel: string;
    minPurchaseQuantity?: string | null;
  } & Inventory,
  proposedPricePerBushel: DecimalInput,
  requestedQuantity: DecimalInput,
): RuleResult {
  if (!dec(proposedPricePerBushel).isFinite() || dec(proposedPricePerBushel).lte(0)) {
    return fail("INVALID_PRICE", "Offer price must be greater than zero");
  }
  if (dec(proposedPricePerBushel).gte(listing.askingPricePerBushel)) {
    return fail(
      "OFFER_NOT_BELOW_ASKING",
      "Offer must be below the asking price; buy at asking instead",
    );
  }
  return validatePurchase(listing, requestedQuantity);
}

// ---------------------------------------------------------------- listings

export type CancellationPlan =
  { ok: true; kind: "FULL" | "REMAINDER" } | { ok: false; code: string; message: string };

/**
 * Client rule: a farmer may cancel only the UNPURCHASED portion of a listing. Purchased (sold or
 * reserved) quantities can never be cancelled by the farmer.
 *  - nothing purchased or reserved -> the whole listing is cancelled (FULL)
 *  - something purchased/reserved  -> only the available remainder is cancelled (REMAINDER)
 */
export function planListingCancellation(
  listing: { status: ListingStatus; salesClosed?: boolean } & Inventory,
): CancellationPlan {
  if (listing.status === "CANCELLED" || listing.status === "SOLD" || listing.salesClosed) {
    return {
      ok: false,
      code: "NOT_CANCELLABLE",
      message: "There is nothing left to cancel on this listing",
    };
  }
  const hasPurchases = dec(listing.sold).gt(0) || dec(listing.reserved).gt(0);
  if (!hasPurchases) return { ok: true, kind: "FULL" };
  if (dec(listing.available).lte(0)) {
    return {
      ok: false,
      code: "NOTHING_UNPURCHASED",
      message: "All remaining bushels are already purchased or reserved",
    };
  }
  return { ok: true, kind: "REMAINDER" };
}

// ---------------------------------------------------------------- transportation bids

/** The freight-relevant state of an order. */
export interface FreightState {
  orderStatus: OrderStatus;
  freightRequestedAt: Date | null;
  selectedTransportationBidId: string | null;
}

/**
 * Client rule: freight is bid AFTER the purchase, once carriers know where the load is going. An
 * order is open for bids when it is paid, the buyer has given a destination, and no carrier has
 * been chosen yet.
 */
export function isOpenForFreight(order: FreightState): boolean {
  return (
    (order.orderStatus === "PAID" || order.orderStatus === "COMPLETED") &&
    order.freightRequestedAt !== null &&
    order.selectedTransportationBidId === null
  );
}

export function canBidOnOrder(order: FreightState): RuleResult {
  if (order.selectedTransportationBidId !== null) {
    return fail("LOAD_AWARDED", "The buyer has already chosen a carrier for this load");
  }
  return isOpenForFreight(order)
    ? ok
    : fail("LOAD_NOT_OPEN", "This load is not open for transportation bids");
}

/** Only unselected bids may be edited, and only while the load is still open. */
export function canModifyBid(bid: { status: BidStatus }, order: FreightState): RuleResult {
  if (bid.status === "SELECTED") return fail("BID_LOCKED", "A selected bid is locked");
  if (bid.status === "WITHDRAWN") return fail("BID_WITHDRAWN", "Bid was withdrawn");
  if (bid.status === "NOT_SELECTED") {
    return fail("LOAD_AWARDED", "The buyer chose another carrier for this load");
  }
  return isOpenForFreight(order)
    ? ok
    : fail("LOAD_NOT_OPEN", "This load is no longer open for bids");
}

/** Withdrawing only needs the bid to be live and unselected. */
export function canWithdrawBid(bid: { status: BidStatus }): RuleResult {
  if (bid.status === "SELECTED") return fail("BID_LOCKED", "A selected bid is locked");
  if (bid.status === "WITHDRAWN") return fail("BID_WITHDRAWN", "Bid was already withdrawn");
  if (bid.status === "NOT_SELECTED") {
    return fail("LOAD_AWARDED", "The buyer chose another carrier for this load");
  }
  return ok;
}

// ---------------------------------------------------------------- reviews

export function canReview(input: {
  order: {
    orderStatus: OrderStatus;
    buyerProfileId: string;
    selectedTransportationBidId: string | null;
  };
  reviewerBuyerProfileId: string;
  targetType: ReviewTargetType;
  alreadyReviewed: boolean;
}): RuleResult {
  const { order } = input;
  if (order.buyerProfileId !== input.reviewerBuyerProfileId) {
    return fail("NOT_BUYER", "Only the buyer of this order can review");
  }
  // The platform facilitates the purchase only: an order is "done" for review purposes once PAID.
  if (order.orderStatus !== "PAID" && order.orderStatus !== "COMPLETED") {
    return fail("NOT_COMPLETED", "Reviews are available once the purchase is paid");
  }
  if (input.targetType === "TRANSPORT_COMPANY" && !order.selectedTransportationBidId) {
    return fail("NO_TRANSPORT", "No transportation company was selected for this order");
  }
  if (input.alreadyReviewed)
    return fail("DUPLICATE_REVIEW", "You already reviewed this party for this order");
  return ok;
}

/** Hidden or removed reviews do not count toward public ratings. */
export function summarizeRatings(
  reviews: ReadonlyArray<{ rating: number; moderationStatus: ModerationStatus }>,
): { average: string | null; count: number } {
  const visible = reviews.filter((r) => r.moderationStatus === "VISIBLE");
  if (visible.length === 0) return { average: null, count: 0 };
  const sum = visible.reduce((acc, r) => acc.plus(r.rating), dec(0));
  return { average: sum.div(visible.length).toDecimalPlaces(2).toFixed(2), count: visible.length };
}
