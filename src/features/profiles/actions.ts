"use server";

import { revalidatePath } from "next/cache";
import { changePasswordSchema, updateProfileSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { changePassword, setAvatar, updateOwnProfile } from "@/server/services/profiles";
import { uploadedAssetSchema } from "@/features/media/schemas";
import { cloudinaryConfig, destroyImages, verifyUpload } from "@/server/integrations/cloudinary";
import { z } from "zod";
import { recordAudit } from "@/server/services/audit";
import { DomainError } from "@/server/errors";

export async function updateProfileAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: updateProfileSchema,
      roles: ["FARMER", "BUYER", "TRANSPORT"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await updateOwnProfile(db, user.id, user.role, input);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "profile.update",
          entityType: "user",
          entityId: user.id,
        });
        revalidatePath("/account/profile");
        return undefined;
      },
    },
    raw,
  );
}

export async function changePasswordAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: changePasswordSchema,
      roles: ["FARMER", "BUYER", "TRANSPORT", "ADMIN"],
      rateLimit: "sensitive",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await changePassword(db, user.id, input.currentPassword, input.newPassword);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "auth.password_changed",
          entityType: "user",
          entityId: user.id,
        });
        return undefined;
      },
    },
    raw,
  );
}

const ALL_ROLES = ["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const;

function revalidateAvatar() {
  // The picture shows in every role's shell and on the seller's listings.
  revalidatePath("/", "layout");
}

/** Saves a freshly uploaded profile picture after proving it is the caller's own Cloudinary upload. */
export async function setAvatarAction(raw: unknown): Promise<ActionResult<{ url: string }>> {
  return runAction(
    {
      schema: z.object({ asset: uploadedAssetSchema }),
      roles: ALL_ROLES,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const cfg = cloudinaryConfig();
        if (!cfg) throw new DomainError("MEDIA_DISABLED", "Photo uploads are not available yet");
        const verified = verifyUpload(cfg, "avatars", user.id, input.asset);
        if (!verified) throw new DomainError("INVALID_UPLOAD", "That upload could not be verified");
        const replaced = await setAvatar(db, user.id, verified);
        await destroyImages(replaced ? [replaced] : []);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "profile.avatar_set",
          entityType: "user",
          entityId: user.id,
        });
        revalidateAvatar();
        return { url: verified.url };
      },
    },
    raw,
  );
}

export async function removeAvatarAction(raw: unknown = {}): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({}),
      roles: ALL_ROLES,
      rateLimit: "mutation",
      handler: async ({ user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        const replaced = await setAvatar(db, user.id, null);
        await destroyImages(replaced ? [replaced] : []);
        await recordAudit(db, {
          actorUserId: user.id,
          action: "profile.avatar_removed",
          entityType: "user",
          entityId: user.id,
        });
        revalidateAvatar();
        return undefined;
      },
    },
    raw,
  );
}
