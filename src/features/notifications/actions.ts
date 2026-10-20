"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { deleteNotifications, markRead } from "@/server/services/notifications";

const ROLES = ["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const;
const ids = z.object({ ids: z.array(z.uuid()).min(1).max(100) });

export async function markAllReadAction(raw: unknown = {}): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({}),
      roles: ROLES,
      rateLimit: "mutation",
      handler: async ({ user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await markRead(db, user.id);
        revalidatePath("/account/notifications");
        return undefined;
      },
    },
    raw,
  );
}

/** Marks specific notifications read (only the caller's own). */
export async function markReadAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: ids,
      roles: ROLES,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await markRead(db, user.id, input.ids);
        revalidatePath("/account/notifications");
        return undefined;
      },
    },
    raw,
  );
}

/** Deletes specific notifications (only the caller's own). */
export async function deleteNotificationsAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: ids,
      roles: ROLES,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await deleteNotifications(db, user.id, { ids: input.ids });
        revalidatePath("/account/notifications");
        return undefined;
      },
    },
    raw,
  );
}

/** Deletes every notification the caller has already read. */
export async function deleteReadNotificationsAction(raw: unknown = {}): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({}),
      roles: ROLES,
      rateLimit: "mutation",
      handler: async ({ user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        await deleteNotifications(db, user.id, { onlyRead: true });
        revalidatePath("/account/notifications");
        return undefined;
      },
    },
    raw,
  );
}
