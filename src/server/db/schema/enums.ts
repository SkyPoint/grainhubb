import { pgEnum } from "drizzle-orm/pg-core";
import {
  ACCOUNT_STATUSES,
  BID_STATUSES,
  EMAIL_STATUSES,
  LISTING_STATUSES,
  MODERATION_STATUSES,
  OFFER_STATUSES,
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
