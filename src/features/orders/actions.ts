"use server";

import { revalidatePath } from "next/cache";
import {
  offerIdSchema,
  offerSchema,
  orderIdSchema,
  purchaseSchema,
  respondOfferSchema,
} from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { purchaseOptions } from "@/server/config/purchase";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { cancelOffer, respondToOffer, submitOffer } from "@/server/services/offers";
import { cancelOrder, directPurchase } from "@/server/services/orders";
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
    "/transport/listings",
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
        const { order } = await directPurchase(
          db,
          { profileId, userId: u.id },
          input.listingId,
          input.quantity,
          purchaseOptions(),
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
        const { offer, order } = await respondToOffer(
          db,
          { profileId, userId: u.id },
          input.offerId,
          input.decision,
          purchaseOptions(),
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
