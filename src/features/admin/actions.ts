"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import {
  refundPaymentIssue,
  adminCancelOffer,
  adminCancelOrderWithNotice,
  adminWithdrawBid,
  approveListing,
  adminRemoveListing,
  moderateReview,
  resolvePaymentIssue,
  retryEmail,
  setUserStatus,
  setBuyerVerification,
  setListingSpecStatus,
} from "@/server/services/admin";
import { setPlatformFee } from "@/server/services/settings";
import { setSpecStatusSchema, uuidSchema } from "@/features/listings/schemas";
import { getPaymentProvider } from "@/server/integrations/payment";

const reason = z.string().trim().min(3, "Please give a short reason").max(500);
const base = { roles: ["ADMIN"] as const, rateLimit: "mutation" as const };

function admin<T extends { id: string } | null>(user: T): { id: string } {
  if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return user;
}

export async function setUserStatusAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        userId: uuidSchema,
        status: z.enum(["ACTIVE", "SUSPENDED"]),
        reason: reason.optional(),
      }),
      ...base,
      handler: async ({ input, user }) => {
        await setUserStatus(db, admin(user), input.userId, input.status, input.reason);
        revalidatePath("/admin/users");
        return undefined;
      },
    },
    raw,
  );
}

export async function setBuyerVerificationAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        userId: uuidSchema,
        verified: z.boolean(),
        scope: z.string().trim().min(3, "Say what was checked").max(300).optional(),
      }),
      ...base,
      handler: async ({ input, user }) => {
        if (input.verified && !input.scope) {
          throw new DomainError("SCOPE_REQUIRED", "Say what was checked", {
            reason: "Say what was checked",
          });
        }
        await setBuyerVerification(db, admin(user), input.userId, input.verified, input.scope);
        revalidatePath("/admin/users");
        return undefined;
      },
    },
    raw,
  );
}

export async function setSpecStatusAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: setSpecStatusSchema,
      ...base,
      handler: async ({ input, user }) => {
        await setListingSpecStatus(db, admin(user), input.listingId, input.status, input.note);
        revalidatePath("/admin/listings");
        revalidatePath("/buyer/marketplace");
        return undefined;
      },
    },
    raw,
  );
}

export async function removeListingAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ listingId: uuidSchema, reason }),
      ...base,
      handler: async ({ input, user }) => {
        await adminRemoveListing(db, admin(user), input.listingId, input.reason);
        revalidatePath("/admin/listings");
        return undefined;
      },
    },
    raw,
  );
}

export async function moderateReviewAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        reviewId: uuidSchema,
        status: z.enum(["VISIBLE", "HIDDEN", "REMOVED"]),
        reason: reason.optional(),
      }),
      ...base,
      handler: async ({ input, user }) => {
        await moderateReview(db, admin(user), input.reviewId, input.status, input.reason);
        revalidatePath("/admin/reviews");
        return undefined;
      },
    },
    raw,
  );
}

export async function resolveIssueAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ eventId: uuidSchema, note: reason }),
      ...base,
      handler: async ({ input, user }) => {
        await resolvePaymentIssue(db, admin(user), input.eventId, input.note);
        revalidatePath("/admin/payments");
        return undefined;
      },
    },
    raw,
  );
}

export async function retryEmailAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ emailId: uuidSchema }),
      ...base,
      handler: async ({ input, user }) => {
        await retryEmail(db, admin(user), input.emailId);
        revalidatePath("/admin/emails");
        return undefined;
      },
    },
    raw,
  );
}

export async function approveListingAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ listingId: uuidSchema }),
      ...base,
      handler: async ({ input, user }) => {
        await approveListing(db, admin(user), input.listingId);
        revalidatePath("/admin/listings");
        return undefined;
      },
    },
    raw,
  );
}

export async function cancelOrderAdminAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ orderId: uuidSchema, reason }),
      ...base,
      handler: async ({ input, user }) => {
        await adminCancelOrderWithNotice(db, admin(user), input.orderId, input.reason);
        revalidatePath("/admin/orders");
        return undefined;
      },
    },
    raw,
  );
}

export async function cancelOfferAdminAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ offerId: uuidSchema, reason }),
      ...base,
      handler: async ({ input, user }) => {
        await adminCancelOffer(db, admin(user), input.offerId, input.reason);
        revalidatePath("/admin/offers");
        return undefined;
      },
    },
    raw,
  );
}

export async function withdrawBidAdminAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ bidId: uuidSchema, reason }),
      ...base,
      handler: async ({ input, user }) => {
        await adminWithdrawBid(db, admin(user), input.bidId, input.reason);
        revalidatePath("/admin/bids");
        return undefined;
      },
    },
    raw,
  );
}

export async function refundIssueAction(raw: unknown): Promise<ActionResult<{ refundId: string }>> {
  return runAction(
    {
      schema: z.object({ eventId: uuidSchema, note: reason }),
      ...base,
      handler: async ({ input, user }) => {
        const result = await refundPaymentIssue(
          db,
          admin(user),
          getPaymentProvider(),
          input.eventId,
          input.note,
        );
        revalidatePath("/admin/payments");
        return result;
      },
    },
    raw,
  );
}

export async function setPlatformFeeAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        percent: z
          .number("Enter a percentage")
          .gt(0, "The fee must be above 0%")
          .max(100, "The fee cannot be above 100%"),
      }),
      ...base,
      handler: async ({ input, user }) => {
        await setPlatformFee(db, admin(user), input.percent);
        revalidatePath("/admin/settings");
        revalidatePath("/buyer/listings", "layout");
        return undefined;
      },
    },
    raw,
  );
}
