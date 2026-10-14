"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { markRead } from "@/server/services/notifications";

export async function markAllReadAction(raw: unknown = {}): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({}),
      roles: ["FARMER", "BUYER", "TRANSPORT", "ADMIN"],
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
