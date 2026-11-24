import { pgEnum } from "drizzle-orm/pg-core";
import {
  ACCOUNT_STATUSES,
  BID_STATUSES,
  EMAIL_STATUSES,
  LISTING_STATUSES,
  MODERATION_STATUSES,
  OFFER_STATUSES,
  PRICING_METHODS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  SAMPLE_STATUSES,
  QUANTITY_UNITS,
  SELLER_TYPES,
  SPEC_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  RESERVATION_STATUSES,
  REVIEW_TARGET_TYPES,
  USER_ROLES,
} from "../../../lib/constants/enums";

export const userRole = pgEnum("user_role", USER_ROLES);
export const accountStatus = pgEnum("account_status", ACCOUNT_STATUSES);
export const listingStatus = pgEnum("listing_status", LISTING_STATUSES);
export const offerStatus = pgEnum("offer_status", OFFER_STATUSES);
export const bidStatus = pgEnum("bid_status", BID_STATUSES);
export const reservationStatus = pgEnum("reservation_status", RESERVATION_STATUSES);
export const paymentStatus = pgEnum("payment_status", PAYMENT_STATUSES);
export const orderStatus = pgEnum("order_status", ORDER_STATUSES);
export const reviewTargetType = pgEnum("review_target_type", REVIEW_TARGET_TYPES);
export const moderationStatus = pgEnum("moderation_status", MODERATION_STATUSES);
export const emailStatus = pgEnum("email_status", EMAIL_STATUSES);
export const specStatus = pgEnum("spec_status", SPEC_STATUSES);
export const quantityUnit = pgEnum("quantity_unit", QUANTITY_UNITS);
export const sellerType = pgEnum("seller_type", SELLER_TYPES);
export const pricingMethod = pgEnum("pricing_method", PRICING_METHODS);
export const sampleStatus = pgEnum("sample_status", SAMPLE_STATUSES);
export const reportStatus = pgEnum("report_status", REPORT_STATUSES);
export const reportTargetType = pgEnum("report_target_type", REPORT_TARGET_TYPES);
