import { and, eq, ne } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { perUnit, unitShort } from "@/lib/domain/units";
import { isPerUnitQuote, quoteRateLabel, quoteTotalLabel } from "@/lib/domain/freight";
import { notify, reportActivity, userIdForProfile, type ProfileKind } from "./notifications";

type Db = NodePgDatabase<Record<string, unknown>>;
type Ex = Pick<Db, "insert" | "select" | "update">;

const link = (path: string) =>
  `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}${path}`;
const money = (v: string) =>
  `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
const qty = (v: string) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 3 });

/** Someone named in an activity email: "Buyer Ali Khan", "Buyer: Ali Khan <ali@x.com>". */
interface Party {
  role: string;
  name: string;
  email: string;
}
const named = (p: Party) => `${p.role} ${p.name}`;
const contact = (p: Party) => `${p.role}: ${p.name} <${p.email}>`;

async function party(ex: Ex, kind: ProfileKind, profileId: string): Promise<Party> {
  if (kind === "FARMER") {
    const [r] = await ex
      .select({ name: s.farmerProfiles.fullName, email: s.users.email })
      .from(s.farmerProfiles)
      .innerJoin(s.users, eq(s.users.id, s.farmerProfiles.userId))
      .where(eq(s.farmerProfiles.id, profileId));
    return { role: "Farmer", name: r?.name ?? "(deleted)", email: r?.email ?? "-" };
  }
  if (kind === "BUYER") {
    const [r] = await ex
      .select({
        name: s.buyerProfiles.fullName,
        company: s.buyerProfiles.companyName,
        email: s.users.email,
      })
      .from(s.buyerProfiles)
      .innerJoin(s.users, eq(s.users.id, s.buyerProfiles.userId))
      .where(eq(s.buyerProfiles.id, profileId));
    return { role: "Buyer", name: r?.company || r?.name || "(deleted)", email: r?.email ?? "-" };
  }
  const [r] = await ex
    .select({ name: s.transportCompanyProfiles.companyName, email: s.users.email })
    .from(s.transportCompanyProfiles)
    .innerJoin(s.users, eq(s.users.id, s.transportCompanyProfiles.userId))
    .where(eq(s.transportCompanyProfiles.id, profileId));
  return { role: "Carrier", name: r?.name ?? "(deleted)", email: r?.email ?? "-" };
}

/**
 * The catalogue of user-facing events. Every function takes the caller's transaction so the
 * notification commits (or rolls back) together with the business change. Each event also sends
 * one "who did what" activity email (reportActivity) for the testing period.
 */

export async function offerReceived(ex: Ex, offer: typeof s.offers.$inferSelect) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, offer.listingId));
  const price = money(offer.proposedPricePerBushel);
  const [buyer, farmer] = await Promise.all([
    party(ex, "BUYER", offer.buyerProfileId),
    party(ex, "FARMER", l.farmerProfileId),
  ]);
  await reportActivity(ex, {
    summary: `${named(buyer)} offered ${price}/${perUnit(l.commodityType)} for ${qty(offer.requestedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}`,
    details: [contact(buyer), contact(farmer)],
    path: "/admin/offers",
    entityType: "offer",
    entityId: offer.id,
  });
  const farmerUser = await userIdForProfile(ex, "FARMER", l.farmerProfileId);
  if (!farmerUser) return;
  await notify(ex, {
    userId: farmerUser,
    type: "OFFER_RECEIVED",
    title: `New offer on ${l.commodityType}`,
    body: `${price}/${perUnit(l.commodityType)} for ${qty(offer.requestedQuantity)} ${unitShort(l.commodityType)}`,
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
  const price = money(offer.proposedPricePerBushel);
  const [buyer, farmer] = await Promise.all([
    party(ex, "BUYER", offer.buyerProfileId),
    party(ex, "FARMER", l.farmerProfileId),
  ]);
  await reportActivity(ex, {
    summary: `${named(farmer)} ${order ? "accepted" : "declined"} ${named(buyer)}'s offer of ${price}/${perUnit(l.commodityType)} on ${l.commodityType}`,
    details: [
      ...(order
        ? [
            `Order GH-${order.orderNumber} created for ${qty(offer.requestedQuantity)} ${unitShort(l.commodityType)}, waiting for payment`,
          ]
        : []),
      contact(farmer),
      contact(buyer),
    ],
    path: order ? "/admin/orders" : "/admin/offers",
    entityType: order ? "order" : "offer",
    entityId: order ? order.id : offer.id,
  });
  const buyerUser = await userIdForProfile(ex, "BUYER", offer.buyerProfileId);
  if (!buyerUser) return;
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
  const closed: { offer: typeof s.offers.$inferSelect; buyer: Party }[] = [];
  for (const offerId of offerIds) {
    const [o] = await ex.select().from(s.offers).where(eq(s.offers.id, offerId));
    if (o) closed.push({ offer: o, buyer: await party(ex, "BUYER", o.buyerProfileId) });
  }
  const farmer = await party(ex, "FARMER", l.farmerProfileId);
  const n = closed.length;
  await reportActivity(ex, {
    summary: `${n} open offer${n === 1 ? " was" : "s were"} closed on ${named(farmer)}'s ${l.commodityType}: the grain is no longer for sale`,
    details: closed.map((c) => contact(c.buyer)),
    path: "/admin/offers",
    entityType: "listing",
    entityId: l.id,
  });
  for (const { offer } of closed) {
    const buyerUser = await userIdForProfile(ex, "BUYER", offer.buyerProfileId);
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
  const buyer = await party(ex, "BUYER", order.buyerProfileId);
  await reportActivity(ex, {
    summary: `${named(buyer)} did not pay for order GH-${order.orderNumber} in time, so the reservation was released`,
    details: [
      `${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}`,
      contact(buyer),
    ],
    path: "/admin/orders",
    entityType: "order",
    entityId: order.id,
  });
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
  const [buyer, farmer] = await Promise.all([
    party(ex, "BUYER", order.buyerProfileId),
    party(ex, "FARMER", order.farmerProfileId),
  ]);
  await reportActivity(ex, {
    summary: `${named(buyer)} ${Number(order.platformFeeAmount) > 0 ? `paid the ${money(order.platformFeeAmount)} platform fee for` : "confirmed (no platform fee)"} order GH-${order.orderNumber} (grain ${money(order.commodityTotal)}, settled off platform)`,
    details: [
      `${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}`,
      contact(buyer),
      contact(farmer),
    ],
    path: "/admin/payments",
    entityType: "order",
    entityId: order.id,
  });
  const [buyerUser, farmerUser] = await Promise.all([
    userIdForProfile(ex, "BUYER", order.buyerProfileId),
    userIdForProfile(ex, "FARMER", order.farmerProfileId),
  ]);
  if (buyerUser) {
    await notify(ex, {
      userId: buyerUser,
      type: "PAYMENT_CONFIRMED",
      title:
        Number(order.platformFeeAmount) > 0
          ? `Platform fee paid: order GH-${order.orderNumber}`
          : `Order confirmed: GH-${order.orderNumber}`,
      body: "The seller will invoice you for the grain. Their contact details are on the order",
      entityType: "order",
      entityId: order.id,
      email: {
        template: "PAYMENT_CONFIRMED_BUYER",
        payload: {
          commodity: l.commodityType,
          orderNumber: order.orderNumber,
          fee: money(order.platformFeeAmount),
          grainTotal: money(order.commodityTotal),
          link: link(`/buyer/orders/${order.id}`),
        },
      },
    });
  }
  if (farmerUser) {
    await notify(ex, {
      userId: farmerUser,
      type: "ORDER_PAID",
      title: `Order GH-${order.orderNumber}: send the buyer an invoice`,
      body: `Invoice ${money(order.commodityTotal)} for ${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}. The buyer's contact details are on the order`,
      entityType: "order",
      entityId: order.id,
      email: {
        template: "PAYMENT_CONFIRMED_FARMER",
        payload: {
          commodity: l.commodityType,
          orderNumber: order.orderNumber,
          quantity: qty(order.purchasedQuantity),
          grainTotal: money(order.commodityTotal),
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
  const [carrier, buyer] = await Promise.all([
    party(ex, "TRANSPORT", bid.transportCompanyProfileId),
    party(ex, "BUYER", row.order.buyerProfileId),
  ]);
  await reportActivity(ex, {
    summary: `${named(carrier)} quoted ${money(bid.quotedAmount)} to haul order GH-${row.order.orderNumber}`,
    details: [
      `${qty(row.order.purchasedQuantity)} ${unitShort(row.commodity)} of ${row.commodity}`,
      contact(carrier),
      contact(buyer),
    ],
    path: "/admin/bids",
    entityType: "order",
    entityId: row.order.id,
  });
  const buyerUser = await userIdForProfile(ex, "BUYER", row.order.buyerProfileId);
  if (!buyerUser) return;
  // The rate the carrier quoted ("$3.20 / bushel"), with the load total for comparison.
  const quoted = isPerUnitQuote(bid)
    ? `${quoteRateLabel(bid)} (${quoteTotalLabel(bid)})`
    : money(bid.quotedAmount);
  await notify(ex, {
    userId: buyerUser,
    type: "NEW_BID",
    title: `New freight quote: order GH-${row.order.orderNumber}`,
    body: quoted,
    entityType: "order",
    entityId: row.order.id,
    email: {
      template: "NEW_BID",
      payload: {
        orderNumber: row.order.orderNumber,
        commodity: row.commodity,
        amount: quoted,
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
  const buyer = await party(ex, "BUYER", order.buyerProfileId);
  await reportActivity(ex, {
    summary: `${named(buyer)} asked carriers to quote order GH-${order.orderNumber}`,
    details: [
      `${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}`,
      `Pickup: ${l.location}`,
      `Delivery: ${destination}`,
      `${carriers.length} carrier${carriers.length === 1 ? "" : "s"} notified`,
      contact(buyer),
    ],
    path: "/admin/orders",
    entityType: "freight",
    entityId: order.id,
  });
  for (const c of carriers) {
    await notify(ex, {
      userId: c.userId,
      type: "FREIGHT_LOAD_POSTED",
      title: `New load: ${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)} of ${l.commodityType}`,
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

/**
 * In-app only: the buyer chose someone else, so these carriers can stop holding a truck. Their
 * activity line is part of transportSelected's email.
 */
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
  const [carrier, buyer, others] = await Promise.all([
    party(ex, "TRANSPORT", row.bid.transportCompanyProfileId),
    party(ex, "BUYER", row.order.buyerProfileId),
    ex
      .select({ id: s.transportationBids.id })
      .from(s.transportationBids)
      .where(and(eq(s.transportationBids.orderId, orderId), ne(s.transportationBids.id, bidId))),
  ]);
  await reportActivity(ex, {
    summary: `${named(buyer)} chose ${named(carrier)} to haul order GH-${row.order.orderNumber} for ${money(row.bid.quotedAmount)}`,
    details: [
      `${qty(row.order.purchasedQuantity)} ${unitShort(row.listing.commodityType)} of ${row.listing.commodityType}`,
      `Pickup: ${row.listing.location}`,
      contact(buyer),
      contact(carrier),
      ...(others.length > 0
        ? [
            `${others.length} other carrier quote${others.length === 1 ? " was" : "s were"} not selected`,
          ]
        : []),
    ],
    path: "/admin/bids",
    entityType: "order",
    entityId: orderId,
  });
  const carrierUser = await userIdForProfile(ex, "TRANSPORT", row.bid.transportCompanyProfileId);
  if (!carrierUser) return;
  await notify(ex, {
    userId: carrierUser,
    type: "TRANSPORT_SELECTED",
    title: `Your bid was selected: load GH-${row.order.orderNumber}`,
    body: `${qty(row.order.purchasedQuantity)} ${unitShort(row.listing.commodityType)} of ${row.listing.commodityType}`,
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
    buyerProfileId: string;
    targetType: "FARMER" | "TRANSPORT_COMPANY";
    targetId: string;
    rating: number;
  },
) {
  const targetKind = review.targetType === "FARMER" ? "FARMER" : "TRANSPORT";
  const [buyer, target] = await Promise.all([
    party(ex, "BUYER", review.buyerProfileId),
    party(ex, targetKind, review.targetId),
  ]);
  await reportActivity(ex, {
    summary: `${named(buyer)} gave ${named(target)} a ${review.rating}-star review`,
    details: [contact(buyer), contact(target)],
    path: "/admin/reviews",
    entityType: "review",
    entityId: review.id,
  });
  const userId = await userIdForProfile(ex, targetKind, review.targetId);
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
  const [buyer, farmer] = await Promise.all([
    party(ex, "BUYER", row.order.buyerProfileId),
    party(ex, "FARMER", row.order.farmerProfileId),
  ]);
  await reportActivity(ex, {
    summary: `${named(buyer)} paid ${money(amount)} for order GH-${row.order.orderNumber} after the reservation expired; ${named(farmer)} needs to refund them`,
    details: [`${row.commodity}`, contact(buyer), contact(farmer)],
    path: "/admin/payments",
    entityType: "order",
    entityId: orderId,
  });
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

/** Admin actions (remove or approve a listing, cancel an order), told as "Admin x did y". */
export async function adminActed(
  ex: Ex,
  adminUserId: string,
  act: {
    action: string;
    reason?: string;
    affected: { kind: ProfileKind; profileId: string };
    path: string;
    entityType: string;
    entityId: string;
  },
) {
  const [[admin], affected] = await Promise.all([
    ex.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, adminUserId)),
    party(ex, act.affected.kind, act.affected.profileId),
  ]);
  await reportActivity(ex, {
    summary: `Admin ${admin?.email ?? "(unknown)"} ${act.action} (${named(affected)})`,
    details: [...(act.reason ? [`Reason: ${act.reason}`] : []), contact(affected)],
    path: act.path,
    entityType: act.entityType,
    entityId: act.entityId,
  });
}

/** The seller sent the buyer an invoice for the grain through GrainHubb. */
export async function invoiceSent(ex: Ex, order: typeof s.orders.$inferSelect, resent: boolean) {
  const [l] = await ex.select().from(s.listings).where(eq(s.listings.id, order.listingId));
  const [seller, buyer] = await Promise.all([
    party(ex, "FARMER", order.farmerProfileId),
    party(ex, "BUYER", order.buyerProfileId),
  ]);
  const [farmer] = await ex
    .select({ phone: s.farmerProfiles.phone })
    .from(s.farmerProfiles)
    .where(eq(s.farmerProfiles.id, order.farmerProfileId));
  await reportActivity(ex, {
    summary: `${named(seller)} ${resent ? "re-sent" : "sent"} an invoice for ${money(order.commodityTotal)} to ${named(buyer)} (order GH-${order.orderNumber})`,
    details: [contact(seller), contact(buyer)],
    path: "/admin/orders",
    entityType: "order",
    entityId: order.id,
  });
  const buyerUser = await userIdForProfile(ex, "BUYER", order.buyerProfileId);
  if (!buyerUser) return;
  await notify(ex, {
    userId: buyerUser,
    type: "INVOICE_RECEIVED",
    title: `Invoice received: order GH-${order.orderNumber}`,
    body: `${seller.name} invoiced ${money(order.commodityTotal)}. Pay the seller directly, then confirm on the order`,
    entityType: "order",
    entityId: order.id,
    email: {
      template: "INVOICE_FROM_SELLER",
      payload: {
        orderNumber: order.orderNumber,
        commodity: l.commodityType,
        quantity: `${qty(order.purchasedQuantity)} ${unitShort(l.commodityType)}`,
        price: money(order.agreedPricePerBushel),
        amount: money(order.commodityTotal),
        sellerName: seller.name,
        sellerPhone: farmer?.phone ?? "-",
        sellerEmail: seller.email,
        paymentInstructions: order.invoicePaymentInstructions ?? "",
        dueDate: order.invoiceDueDate,
        link: link(`/buyer/orders/${order.id}`),
      },
    },
  });
}
