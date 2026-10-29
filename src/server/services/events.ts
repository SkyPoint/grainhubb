import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { notify, userIdForProfile } from "./notifications";

type Db = NodePgDatabase<Record<string, unknown>>;
type Ex = Pick<Db, "insert" | "select" | "update">;

const link = (path: string) =>
  `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;
const money = (v: string) =>
  `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
const qty = (v: string) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 3 });

/**
 * The catalogue of user-facing events. Every function takes the caller's transaction so the
 * notification commits (or rolls back) together with the business change.
 */

export async function offerReceived(ex: Ex, offer: typeof s.offers.$inferSelect) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, offer.listingId));
  const farmerUser = await userIdForProfile(ex, "FARMER", l.farmerProfileId);
  if (!farmerUser) return;
  const price = money(offer.proposedPricePerBushel);
  await notify(ex, {
    userId: farmerUser,
    type: "OFFER_RECEIVED",
    title: `New offer on ${l.commodityType}`,
    body: `${price}/bu for ${qty(offer.requestedQuantity)} bu`,
    entityType: "offer",
    entityId: offer.id,
    email: {
      template: "OFFER_RECEIVED",
      payload: {
        commodity: l.commodityType,
        quantity: qty(offer.requestedQuantity),
        price,
        link: link("/farmer/offers"),
      },
    },
  });
}

export async function offerDecided(
  ex: Ex,
  offer: typeof s.offers.$inferSelect,
  order: { id: string; orderNumber: number } | null,
) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, offer.listingId));
  const buyerUser = await userIdForProfile(ex, "BUYER", offer.buyerProfileId);
  if (!buyerUser) return;
  const price = money(offer.proposedPricePerBushel);
  if (order) {
    await notify(ex, {
      userId: buyerUser,
      type: "OFFER_ACCEPTED",
      title: `Offer accepted: ${l.commodityType}`,
      body: `Order GH-${order.orderNumber} is waiting for payment`,
      entityType: "order",
      entityId: order.id,
      email: {
        template: "OFFER_ACCEPTED",
        payload: {
          commodity: l.commodityType,
          quantity: qty(offer.requestedQuantity),
          price,
          orderNumber: order.orderNumber,
          link: link(`/buyer/orders/${order.id}`),
        },
      },
    });
  } else {
    await notify(ex, {
      userId: buyerUser,
      type: "OFFER_DECLINED",
      title: `Offer declined: ${l.commodityType}`,
      entityType: "listing",
      entityId: l.id,
      email: {
        template: "OFFER_DECLINED",
        payload: { commodity: l.commodityType, price, link: link(`/buyer/listings/${l.id}`) },
      },
    });
  }
}

/** Tells buyers whose open offers were just closed (listing cancelled or sold out). */
export async function offersClosed(ex: Ex, listingId: string, offerIds: string[]) {
  if (offerIds.length === 0) return;
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, listingId));
  for (const offerId of offerIds) {
    const [o] = await ex.select().from(s.offers).where(eq(s.offers.id, offerId));
    const buyerUser = o && (await userIdForProfile(ex, "BUYER", o.buyerProfileId));
    if (!buyerUser) continue;
    await notify(ex, {
      userId: buyerUser,
      type: "OFFER_CLOSED",
      title: `Offer closed: ${l.commodityType}`,
      body: "The remaining grain is no longer for sale",
      entityType: "listing",
      entityId: l.id,
      email: {
        template: "OFFER_CLOSED",
        payload: { commodity: l.commodityType, link: link("/buyer/marketplace") },
      },
    });
  }
}

export async function reservationExpired(ex: Ex, order: typeof s.orders.$inferSelect) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, order.listingId));
  const buyerUser = await userIdForProfile(ex, "BUYER", order.buyerProfileId);
  if (!buyerUser) return;
  await notify(ex, {
    userId: buyerUser,
    type: "RESERVATION_EXPIRED",
    title: `Reservation expired: order GH-${order.orderNumber}`,
    body: "Payment was not completed in time",
    entityType: "order",
    entityId: order.id,
    email: {
      template: "RESERVATION_EXPIRED",
      payload: {
        commodity: l.commodityType,
        orderNumber: order.orderNumber,
        link: link(`/buyer/orders/${order.id}`),
      },
    },
  });
}

export async function paymentConfirmed(ex: Ex, order: typeof s.orders.$inferSelect) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, order.listingId));
  const [buyerUser, farmerUser] = await Promise.all([
    userIdForProfile(ex, "BUYER", order.buyerProfileId),
    userIdForProfile(ex, "FARMER", order.farmerProfileId),
  ]);
  if (buyerUser) {
    await notify(ex, {
      userId: buyerUser,
      type: "PAYMENT_CONFIRMED",
      title: `Payment confirmed: order GH-${order.orderNumber}`,
      body: "Request freight quotes for delivery and review the seller",
      entityType: "order",
      entityId: order.id,
      email: {
        template: "PAYMENT_CONFIRMED_BUYER",
        payload: {
          commodity: l.commodityType,
          orderNumber: order.orderNumber,
          total: money(order.checkoutTotal),
          link: link(`/buyer/orders/${order.id}`),
        },
      },
    });
  }
  if (farmerUser) {
    await notify(ex, {
      userId: farmerUser,
      type: "ORDER_PAID",
      title: `Order GH-${order.orderNumber} paid`,
      body: `${qty(order.purchasedQuantity)} bu of ${l.commodityType}`,
      entityType: "order",
      entityId: order.id,
      email: {
        template: "PAYMENT_CONFIRMED_FARMER",
        payload: {
          commodity: l.commodityType,
          orderNumber: order.orderNumber,
          quantity: qty(order.purchasedQuantity),
          link: link(`/farmer/orders/${order.id}`),
        },
      },
    });
  }
}

/** A carrier quoted the buyer's load: the buyer has to come back and choose. */
export async function bidPlaced(ex: Ex, bid: typeof s.transportationBids.$inferSelect) {
  if (!bid.orderId) return;
  const [row] = await ex
    .select({ order: s.orders, commodity: s.listings.commodityType })
    .from(s.orders)
    .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
    .where(eq(s.orders.id, bid.orderId));
  if (!row) return;
  const buyerUser = await userIdForProfile(ex, "BUYER", row.order.buyerProfileId);
  if (!buyerUser) return;
  await notify(ex, {
    userId: buyerUser,
    type: "NEW_BID",
    title: `New freight quote: order GH-${row.order.orderNumber}`,
    body: money(bid.quotedAmount),
    entityType: "order",
    entityId: row.order.id,
    email: {
      template: "NEW_BID",
      payload: {
        orderNumber: row.order.orderNumber,
        commodity: row.commodity,
        amount: money(bid.quotedAmount),
        link: link(`/buyer/orders/${row.order.id}`),
      },
    },
  });
}

const place = (...parts: (string | null)[]) => parts.filter(Boolean).join(", ");

/**
 * A paid load is open for bids: every active carrier hears about it. Only the route (pickup area and
 * destination city/state/ZIP) goes out; nothing that identifies the buyer.
 */
export async function freightRequested(ex: Ex, order: typeof s.orders.$inferSelect) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, order.listingId));
  const carriers = await ex
    .select({ userId: s.users.id })
    .from(s.transportCompanyProfiles)
    .innerJoin(s.users, eq(s.users.id, s.transportCompanyProfiles.userId))
    .where(eq(s.users.status, "ACTIVE"));
  const destination = place(order.deliveryCity, order.deliveryState, order.deliveryPostalCode);
  for (const c of carriers) {
    await notify(ex, {
      userId: c.userId,
      type: "FREIGHT_LOAD_POSTED",
      title: `New load: ${qty(order.purchasedQuantity)} bu of ${l.commodityType}`,
      body: `${l.location} to ${destination}`,
      entityType: "freight",
      entityId: order.id,
      email: {
        template: "FREIGHT_LOAD_POSTED",
        payload: {
          commodity: l.commodityType,
          quantity: qty(order.purchasedQuantity),
          pickup: l.location,
          destination,
          link: link(`/transport/freight/${order.id}`),
        },
      },
    });
  }
}

/** In-app only: the buyer chose someone else, so these carriers can stop holding a truck. */
export async function bidsNotSelected(
  ex: Ex,
  order: typeof s.orders.$inferSelect,
  bids: (typeof s.transportationBids.$inferSelect)[],
) {
  for (const bid of bids) {
    const carrierUser = await userIdForProfile(ex, "TRANSPORT", bid.transportCompanyProfileId);
    if (!carrierUser) continue;
    await notify(ex, {
      userId: carrierUser,
      type: "BID_NOT_SELECTED",
      title: `Load GH-${order.orderNumber} went to another carrier`,
      body: `Your quote: ${money(bid.quotedAmount)}`,
      entityType: "freight",
      entityId: order.id,
    });
  }
}

/**
 * The ONLY place buyer contact details leave the platform in an email: sent to the carrier the
 * buyer chose, after that buyer has paid.
 */
export async function transportSelected(ex: Ex, orderId: string, bidId: string) {
  const [row] = await ex
    .select({
      order: s.orders,
      listing: s.listings,
      bid: s.transportationBids,
      buyer: s.buyerProfiles,
    })
    .from(s.orders)
    .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
    .innerJoin(s.transportationBids, eq(s.transportationBids.id, bidId))
    .innerJoin(s.buyerProfiles, eq(s.orders.buyerProfileId, s.buyerProfiles.id))
    .where(eq(s.orders.id, orderId));
  if (!row) return;
  const carrierUser = await userIdForProfile(ex, "TRANSPORT", row.bid.transportCompanyProfileId);
  if (!carrierUser) return;
  await notify(ex, {
    userId: carrierUser,
    type: "TRANSPORT_SELECTED",
    title: `Your bid was selected: load GH-${row.order.orderNumber}`,
    body: `${qty(row.order.purchasedQuantity)} bu of ${row.listing.commodityType}`,
    entityType: "order",
    entityId: orderId,
    email: {
      template: "TRANSPORT_SELECTED",
      payload: {
        orderNumber: row.order.orderNumber,
        commodity: row.listing.commodityType,
        quantity: qty(row.order.purchasedQuantity),
        quotedAmount: money(row.bid.quotedAmount),
        pickup: row.listing.location,
        destination: place(
          row.order.deliveryAddressLine,
          row.order.deliveryCity,
          row.order.deliveryState,
          row.order.deliveryPostalCode,
        ),
        buyerName: row.buyer.companyName || row.buyer.fullName,
        buyerPhone: row.buyer.phone,
        link: link(`/transport/loads/${orderId}`),
      },
    },
  });
}

export async function reviewReceived(
  ex: Ex,
  review: {
    id: string;
    targetType: "FARMER" | "TRANSPORT_COMPANY";
    targetId: string;
    rating: number;
  },
) {
  const userId = await userIdForProfile(
    ex,
    review.targetType === "FARMER" ? "FARMER" : "TRANSPORT",
    review.targetId,
  );
  if (!userId) return;
  await notify(ex, {
    userId,
    type: "NEW_REVIEW",
    title: `New ${review.rating}-star review`,
    entityType: "review",
    entityId: review.id,
    email: {
      template: "NEW_REVIEW",
      payload: { rating: review.rating, link: link("/account/profile") },
    },
  });
}

/** Money was taken for an order that can no longer be fulfilled: the seller must offer the refund. */
export async function refundNeeded(ex: Ex, orderId: string, amount: string) {
  const [row] = await ex
    .select({ order: s.orders, commodity: s.listings.commodityType })
    .from(s.orders)
    .innerJoin(s.listings, eq(s.orders.listingId, s.listings.id))
    .where(eq(s.orders.id, orderId));
  if (!row) return;
  const farmerUser = await userIdForProfile(ex, "FARMER", row.order.farmerProfileId);
  if (!farmerUser) return;
  await notify(ex, {
    userId: farmerUser,
    type: "REFUND_NEEDED",
    title: `Refund needed: order GH-${row.order.orderNumber}`,
    body: "A buyer paid after the reservation expired. Please refund them.",
    entityType: "order",
    entityId: orderId,
    email: {
      template: "REFUND_NEEDED",
      payload: {
        orderNumber: row.order.orderNumber,
        commodity: row.commodity,
        amount: money(amount),
        link: link(`/farmer/orders/${orderId}`),
      },
    },
  });
}
