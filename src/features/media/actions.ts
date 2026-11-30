"use server";

import { uploadTicketSchema } from "./schemas";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { DomainError } from "@/server/errors";
import {
  cloudinaryConfig,
  createUploadTicket,
  type UploadTicket,
} from "@/server/integrations/cloudinary";

/**
 * Signs one direct-to-Cloudinary upload. The public id (and so the folder) is chosen here and bound
 * into the signature, so a user can only ever upload into their own folder.
 */
export async function createUploadTicketAction(raw: unknown): Promise<ActionResult<UploadTicket>> {
  return runAction(
    {
      schema: uploadTicketSchema,
      roles: ["FARMER", "BUYER", "TRANSPORT", "ADMIN"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        if (!user) throw new DomainError("UNAUTHENTICATED", "Please sign in");
        if (input.kind === "listings" && user.role !== "FARMER") {
          throw new DomainError("FORBIDDEN", "Only sellers can add listing photos");
        }
        const cfg = cloudinaryConfig();
        if (!cfg) throw new DomainError("MEDIA_DISABLED", "Photo uploads are not available yet");
        return createUploadTicket(cfg, input.kind, user.id);
      },
    },
    raw,
  );
}
