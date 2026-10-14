"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { getBuyerProfileId } from "@/server/services/profiles";
import { createReview } from "@/server/services/reviews";
import { recordAudit } from "@/server/services/audit";
import { reviewSchema } from "./schemas";

export async function submitReviewAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: reviewSchema,
      roles: ["BUYER"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const buyerProfileId = await getBuyerProfileId(db, user.id);
        const review = await createReview(db, buyerProfileId, input);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "review.create",
          entityType: "review",
          entityId: review.id,
          metadata: { orderId: input.orderId, targetType: input.targetType },
        });
        revalidatePath(`/buyer/orders/${input.orderId}`);
        return undefined;
      },
    },
    raw,
  );
}
