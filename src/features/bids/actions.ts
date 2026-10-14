"use server";

import { revalidatePath } from "next/cache";
import { placeBidSchema, updateBidSchema, withdrawBidSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { placeBid, updateBid, withdrawBid } from "@/server/services/bids";
import { getTransportProfileId } from "@/server/services/profiles";
import { recordAudit } from "@/server/services/audit";

function revalidateBids(listingId: string) {
  revalidatePath("/transport/bids");
  revalidatePath("/transport/dashboard");
  revalidatePath(`/transport/listings/${listingId}`);
  revalidatePath(`/buyer/listings/${listingId}`);
  revalidatePath(`/farmer/listings/${listingId}`);
}

export async function placeBidAction(raw: unknown): Promise<ActionResult<{ bidId: string }>> {
  return runAction(
    {
      schema: placeBidSchema,
      roles: ["TRANSPORT"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const companyId = await getTransportProfileId(db, user.id);
        const bid = await placeBid(db, companyId, input.listingId, input.values);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "bid.place",
          entityType: "transportation_bid",
          entityId: bid.id,
          metadata: { listingId: bid.listingId },
        });
        revalidateBids(bid.listingId);
        return { bidId: bid.id };
      },
    },
    raw,
  );
}

export async function updateBidAction(raw: unknown): Promise<ActionResult<{ bidId: string }>> {
  return runAction(
    {
      schema: updateBidSchema,
      roles: ["TRANSPORT"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const companyId = await getTransportProfileId(db, user.id);
        const bid = await updateBid(db, companyId, input.bidId, input.values);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "bid.update",
          entityType: "transportation_bid",
          entityId: bid.id,
        });
        revalidateBids(bid.listingId);
        return { bidId: bid.id };
      },
    },
    raw,
  );
}

export async function withdrawBidAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: withdrawBidSchema,
      roles: ["TRANSPORT"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const companyId = await getTransportProfileId(db, user.id);
        const bid = await withdrawBid(db, companyId, input.bidId);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "bid.withdraw",
          entityType: "transportation_bid",
          entityId: bid.id,
        });
        revalidateBids(bid.listingId);
        return undefined;
      },
    },
    raw,
  );
}
