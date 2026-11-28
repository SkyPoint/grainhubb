import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { FeeTier } from "../../../lib/domain/pricing";
import { orderStatus, paymentStatus, reservationStatus } from "./enums";
import { createdAt, id, money, quantity, unitPrice, updatedAt } from "./_shared";
import { listings } from "./listings";
import { offers } from "./offers";
import { transportationBids } from "./bids";
import { buyerProfiles, farmerProfiles, users } from "./users";

export const orders = pgTable(
  "orders",
  {
    id: id(),
    /** Human-friendly reference, e.g. GH-1042. */
    orderNumber: integer("order_number").generatedAlwaysAsIdentity({ startWith: 1000 }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    farmerProfileId: uuid("farmer_profile_id")
      .notNull()
      .references(() => farmerProfiles.id, { onDelete: "restrict" }),
    buyerProfileId: uuid("buyer_profile_id")
      .notNull()
      .references(() => buyerProfiles.id, { onDelete: "restrict" }),
    offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),
    /** Optional: buyers may use their own carrier. Stored separately from commodity money. */
    selectedTransportationBidId: uuid("selected_transportation_bid_id").references(
      () => transportationBids.id,
      { onDelete: "restrict" },
    ),
    transportSelectedAt: timestamp("transport_selected_at", { withTimezone: true }),
    /**
     * The grain is paid for off platform. These are simple acknowledgements, not payment tracking:
     * the buyer says "I paid the seller", the seller says "I received payment".
     */
    /**
     * The seller's invoice for the grain, sent through GrainHubb (emailed to the buyer). The payment
     * itself still happens off platform. Sending again replaces these and re-sends the email.
     */
    invoiceSentAt: timestamp("invoice_sent_at", { withTimezone: true }),
    invoicePaymentInstructions: text("invoice_payment_instructions"),
    invoiceDueDate: date("invoice_due_date", { mode: "string" }),
    buyerConfirmedPaidAt: timestamp("buyer_confirmed_paid_at", { withTimezone: true }),
    sellerConfirmedPaidAt: timestamp("seller_confirmed_paid_at", { withTimezone: true }),
    /**
     * Where the buyer wants the grain delivered. Set after payment when the buyer asks carriers for
     * freight quotes (client rule: carriers bid only once they know where the load is going).
     * Carriers see city/state/ZIP while bidding; the street address only once they are selected.
     */
    deliveryAddressLine: text("delivery_address_line"),
    deliveryCity: text("delivery_city"),
    deliveryState: text("delivery_state"),
    deliveryPostalCode: text("delivery_postal_code"),
    /** When the load was opened to carriers for bids. Null: no freight requested (yet). */
    freightRequestedAt: timestamp("freight_requested_at", { withTimezone: true }),
    purchasedQuantity: quantity("purchased_quantity").notNull(),
    agreedPricePerBushel: unitPrice("agreed_price_per_bushel").notNull(),
    commodityTotal: money("commodity_total").notNull(),
    platformFeeAmount: money("platform_fee_amount").notNull().default("0"),
    /**
     * How the fee was worked out, frozen at purchase: short tons x rate for the buyer's plan.
     * Null on orders from before per-ton pricing (those used a percentage of the grain total).
     */
    feeTons: quantity("fee_tons"),
    feeRatePerTon: unitPrice("fee_rate_per_ton"),
    feeTier: text("fee_tier").$type<FeeTier>(),
    checkoutTotal: money("checkout_total").notNull(),
    paymentStatus: paymentStatus("payment_status").notNull().default("PENDING"),
    orderStatus: orderStatus("order_status").notNull().default("PENDING_PAYMENT"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    check("orders_quantity_positive", sql`${t.purchasedQuantity} > 0`),
    check("orders_price_positive", sql`${t.agreedPricePerBushel} > 0`),
    check("orders_money_nonneg", sql`${t.commodityTotal} >= 0 and ${t.platformFeeAmount} >= 0`),
    // Transportation is never part of the GrainHubb checkout total.
    check(
      "orders_checkout_total",
      sql`${t.checkoutTotal} = ${t.commodityTotal} + ${t.platformFeeAmount}`,
    ),
    index("orders_buyer_idx").on(t.buyerProfileId, t.createdAt),
    index("orders_farmer_idx").on(t.farmerProfileId, t.createdAt),
    index("orders_listing_idx").on(t.listingId),
    index("orders_bid_idx").on(t.selectedTransportationBidId),
    index("orders_status_idx").on(t.orderStatus, t.paymentStatus),
    // Drives the carriers' "available loads" list.
    index("orders_freight_open_idx")
      .on(t.freightRequestedAt)
      .where(sql`${t.freightRequestedAt} is not null and ${t.selectedTransportationBidId} is null`),
  ],
);

export const inventoryReservations = pgTable(
  "inventory_reservations",
  {
    id: id(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "restrict" }),
    buyerProfileId: uuid("buyer_profile_id")
      .notNull()
      .references(() => buyerProfiles.id, { onDelete: "restrict" }),
    offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    quantity: quantity("quantity").notNull(),
    status: reservationStatus("status").notNull().default("ACTIVE"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (t) => [
    check("reservations_quantity_positive", sql`${t.quantity} > 0`),
    // Drives the expiry cron: find ACTIVE reservations past expires_at.
    index("reservations_expiry_idx").on(t.status, t.expiresAt),
    index("reservations_listing_idx").on(t.listingId),
    index("reservations_order_idx").on(t.orderId),
  ],
);

/** Append-only transaction history for sensitive order events (SRS 12.7). */
export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt)],
);
