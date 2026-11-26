"use server";

import { revalidatePath } from "next/cache";
import {
  offerIdSchema,
  offerSchema,
  orderIdSchema,
  purchaseSchema,
  respondOfferSchema,
  sendInvoiceSchema,
} from "./schemas";
import { formatPaymentInstructions } from "./payment-details";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { purchaseOptionsForCheckout } from "@/server/config/purchase";
import { db } from "@/server/db";
import { releaseExpiredReservationsIfDue } from "@/server/jobs/release-expired";
import { DomainError } from "@/server/errors";
import { cancelOffer, respondToOffer, submitOffer } from "@/server/services/offers";
import { cancelOrder, directPurchase } from "@/server/services/orders";
import { confirmOffPlatformPayment, sendInvoice } from "@/server/services/off-platform-payment";
import { getBuyerProfileId, getFarmerProfileId } from "@/server/services/profiles";
import { recordAudit } from "@/server/services/audit";

function revalidateTrading(listingId?: string) {
  for (const p of [
    "/buyer/orders",
    "/buyer/offers",
    "/buyer/dashboard",
    "/buyer/marketplace",
    "/farmer/offers",
    "/farmer/orders",
    "/farmer/listings",
    "/farmer/dashboard",
  ]) {
    revalidatePath(p);
  }
  if (listingId) {
    revalidatePath(`/buyer/listings/${listingId}`);
    revalidatePath(`/farmer/listings/${listingId}`);
  }
}

const needUser = <T>(u: T | null): T => {
  if (!u) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return u;
};

// ------------------------------------------------------------------ buyer

export async function directPurchaseAction(
  raw: unknown,
): Promise<ActionResult<{ orderId: string }>> {
  return runAction(
    {
      schema: purchaseSchema,
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getBuyerProfileId(db, u.id);
        await releaseExpiredReservationsIfDue(); // free stock held by expired reservations first
        const { order } = await directPurchase(
          db,
          { profileId, userId: u.id },
          input.listingId,
          input.quantity,
          await purchaseOptionsForCheckout(),
        );
        await recordAudit(db, {
          actorUserId: u.id,
          action: "order.create_direct",
          entityType: "order",
          entityId: order.id,
          metadata: { listingId: input.listingId, quantity: order.purchasedQuantity },
        });
        revalidateTrading(input.listingId);
        return { orderId: order.id };
      },
    },
    raw,
  );
}

export async function submitOfferAction(raw: unknown): Promise<ActionResult<{ offerId: string }>> {
  return runAction(
    {
      schema: offerSchema,
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getBuyerProfileId(db, u.id);
        const offer = await submitOffer(db, profileId, input.listingId, {
          pricePerBushel: input.pricePerBushel,
          quantity: input.quantity,
        });
        await recordAudit(db, {
          actorUserId: u.id,
          action: "offer.submit",
          entityType: "offer",
          entityId: offer.id,
          metadata: { listingId: input.listingId },
        });
        revalidateTrading(input.listingId);
        return { offerId: offer.id };
      },
    },
    raw,
  );
}

export async function cancelOfferAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: offerIdSchema,
      roles: ["BUYER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const offer = await cancelOffer(db, await getBuyerProfileId(db, u.id), input.offerId);
        await recordAudit(db, {
          actorUserId: u.id,
          action: "offer.cancel",
          entityType: "offer",
          entityId: offer.id,
        });
        revalidateTrading(offer.listingId);
        return undefined;
      },
    },
    raw,
  );
}

export async function cancelOrderAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: orderIdSchema,
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getBuyerProfileId(db, u.id);
        await cancelOrder(db, { profileId, userId: u.id }, input.orderId);
        await recordAudit(db, {
          actorUserId: u.id,
          action: "order.cancel",
          entityType: "order",
          entityId: input.orderId,
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        revalidateTrading();
        return undefined;
      },
    },
    raw,
  );
}

// ------------------------------------------------------------------ farmer

export async function respondOfferAction(
  raw: unknown,
): Promise<ActionResult<{ orderId: string | null }>> {
  return runAction(
    {
      schema: respondOfferSchema,
      roles: ["FARMER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getFarmerProfileId(db, u.id);
        await releaseExpiredReservationsIfDue();
        const { offer, order } = await respondToOffer(
          db,
          { profileId, userId: u.id },
          input.offerId,
          input.decision,
          await purchaseOptionsForCheckout(),
        );
        await recordAudit(db, {
          actorUserId: u.id,
          action: input.decision === "ACCEPT" ? "offer.accept" : "offer.decline",
          entityType: "offer",
          entityId: offer.id,
          metadata: { orderId: order?.id ?? null },
        });
        revalidateTrading(offer.listingId);
        return { orderId: order?.id ?? null };
      },
    },
    raw,
  );
}

/**
 * "I paid the seller" (buyer) or "I received the payment" (seller). Only an acknowledgement: the
 * grain is paid for outside GrainHubb, so nothing is charged or verified here.
 */
export async function confirmOffPlatformPaymentAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: orderIdSchema,
      roles: ["BUYER", "FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const party = u.role === "BUYER" ? "BUYER" : "SELLER";
        const profileId =
          party === "BUYER"
            ? await getBuyerProfileId(db, u.id)
            : await getFarmerProfileId(db, u.id);
        await confirmOffPlatformPayment(db, { party, profileId, userId: u.id }, input.orderId);
        await recordAudit(db, {
          actorUserId: u.id,
          action: party === "BUYER" ? "order.buyer_confirmed_paid" : "order.seller_confirmed_paid",
          entityType: "order",
          entityId: input.orderId,
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        revalidatePath(`/farmer/orders/${input.orderId}`);
        revalidatePath("/admin/orders");
        return undefined;
      },
    },
    raw,
  );
}

/** Seller: email the buyer an invoice for the grain (the buyer then pays the seller off platform). */
export async function sendInvoiceAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: sendInvoiceSchema,
      roles: ["FARMER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        const u = needUser(user);
        const profileId = await getFarmerProfileId(db, u.id);
        const { resent } = await sendInvoice(db, { profileId, userId: u.id }, input.orderId, {
          paymentInstructions: formatPaymentInstructions(input.payment),
          dueDate: input.dueDate,
        });
        await recordAudit(db, {
          actorUserId: u.id,
          action: resent ? "order.invoice_resent" : "order.invoice_sent",
          entityType: "order",
          entityId: input.orderId,
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        revalidatePath(`/farmer/orders/${input.orderId}`);
        return undefined;
      },
    },
    raw,
  );
}
