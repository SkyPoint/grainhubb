/** Single source of truth for domain enums (used by DB schema, validation and UI). */

export const USER_ROLES = ["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED", "PENDING"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const LISTING_STATUSES = [
  "PENDING",
  "ACTIVE",
  "PARTIALLY_SOLD",
  "SOLD",
  "CANCELLED",
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const OFFER_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

/** NOT_SELECTED: the buyer chose another carrier for that load. */
export const BID_STATUSES = ["ACTIVE", "SELECTED", "WITHDRAWN", "NOT_SELECTED"] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

export const RESERVATION_STATUSES = ["ACTIVE", "COMMITTED", "RELEASED", "EXPIRED"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const PAYMENT_STATUSES = ["PENDING", "SUCCEEDED", "FAILED", "CANCELLED", "EXPIRED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * Order lifecycle. PAID is the platform's final success state: the platform facilitates the purchase
 * only (client decision: delivery tracking, confirmation and disputes are out of scope). COMPLETED is
 * kept in the enum for compatibility but is not used.
 */
export const ORDER_STATUSES = ["PENDING_PAYMENT", "PAID", "COMPLETED", "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const REVIEW_TARGET_TYPES = ["FARMER", "TRANSPORT_COMPANY"] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

export const MODERATION_STATUSES = ["VISIBLE", "HIDDEN", "REMOVED"] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const EMAIL_STATUSES = ["PENDING", "SENT", "FAILED"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/** How a listing's spec sheet is backed. NOT_VERIFIED = no specs entered / nothing confirmed. */
export const SPEC_STATUSES = [
  "NOT_VERIFIED",
  "SELF_REPORTED",
  "SAMPLE_TESTED",
  "OFFICIALLY_INSPECTED",
] as const;
export type SpecStatus = (typeof SPEC_STATUSES)[number];

/** What a listing quantity / price is measured in. Grain sells by the bushel, hay by the ton. */
export const QUANTITY_UNITS = ["BUSHEL", "TON"] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

/** Non-farmer sellers (brokers, grain companies) use the seller profile type. */
export const SELLER_TYPES = ["FARMER", "BROKER", "BUYER_SELLER", "OTHER"] as const;
export type SellerType = (typeof SELLER_TYPES)[number];

/** How a carrier prices a haul: the stored quote is always the resulting total. */
export const PRICING_METHODS = ["FLAT", "PER_BUSHEL", "PER_TON", "PER_CWT"] as const;
export type PricingMethod = (typeof PRICING_METHODS)[number];

/** Sample submission lifecycle (SRS: requested -> shipped -> received -> tested -> published). */
export const SAMPLE_STATUSES = [
  "REQUESTED",
  "SHIPPED",
  "RECEIVED",
  "TESTED",
  "PUBLISHED",
  "REJECTED",
] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];

/** What a published sample result makes the listing: tested by a lab or officially inspected. */
export const SAMPLE_RESULT_KINDS = ["SAMPLE_TESTED", "OFFICIALLY_INSPECTED"] as const;
export type SampleResultKind = (typeof SAMPLE_RESULT_KINDS)[number];

export const REPORT_STATUSES = ["OPEN", "ACTIONED", "DISMISSED"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_TARGET_TYPES = ["REVIEW", "POST", "COMMENT", "MESSAGE"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const DISCUSSION_CATEGORIES = [
  "General",
  "Markets & prices",
  "Hay",
  "Grain handling & storage",
  "Trucking & freight",
  "Using GrainHubb",
] as const;
