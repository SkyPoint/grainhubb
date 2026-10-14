"use server";

import { revalidatePath } from "next/cache";
import { cancelListingSchema, listingFormSchema, updateListingSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { getEnv } from "@/env";
import { DomainError } from "@/server/errors";
import { cancelListing, createListing, updateListing } from "@/server/services/listings";
import { getFarmerProfileId } from "@/server/services/profiles";
import { recordAudit } from "@/server/services/audit";

function revalidateListings() {
  revalidatePath("/farmer/listings");
  revalidatePath("/farmer/dashboard");
  revalidatePath("/buyer/marketplace");
  revalidatePath("/transport/listings");
}

export async function createListingAction(
  raw: unknown,
): Promise<ActionResult<{ listingId: string }>> {
  return runAction(
    {
      schema: listingFormSchema,
      roles: ["FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const farmerProfileId = await getFarmerProfileId(db, user.id);
        const listing = await createListing(db, farmerProfileId, input, {
          requireApproval: getEnv().LISTING_APPROVAL_REQUIRED,
        });
        await recordAudit(db, {
          actorUserId: user.id,
          action: "listing.create",
          entityType: "listing",
          entityId: listing.id,
          metadata: { status: listing.status },
        });
        revalidateListings();
        return { listingId: listing.id };
      },
    },
    raw,
  );
}

export async function updateListingAction(
  raw: unknown,
): Promise<ActionResult<{ listingId: string }>> {
  return runAction(
    {
      schema: updateListingSchema,
      roles: ["FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const farmerProfileId = await getFarmerProfileId(db, user.id);
        const listing = await updateListing(db, farmerProfileId, input.listingId, input.values);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "listing.update",
          entityType: "listing",
          entityId: listing.id,
        });
        revalidateListings();
        return { listingId: listing.id };
      },
    },
    raw,
  );
}

export async function cancelListingAction(
  raw: unknown,
): Promise<ActionResult<{ kind: "FULL" | "REMAINDER" }>> {
  return runAction(
    {
      schema: cancelListingSchema,
      roles: ["FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const farmerProfileId = await getFarmerProfileId(db, user.id);
        const { listing, kind } = await cancelListing(db, farmerProfileId, input.listingId);
        await recordAudit(db, {
          actorUserId: user.id,
          action: kind === "FULL" ? "listing.cancel" : "listing.cancel_remainder",
          entityType: "listing",
          entityId: listing.id,
        });
        revalidateListings();
        return { kind };
      },
    },
    raw,
  );
}
