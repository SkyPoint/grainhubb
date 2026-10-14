"use server";

import { revalidatePath } from "next/cache";
import { changePasswordSchema, updateProfileSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { changePassword, updateOwnProfile } from "@/server/services/profiles";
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
