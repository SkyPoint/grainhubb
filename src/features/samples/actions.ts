"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { getFarmerProfileId } from "@/server/services/profiles";
import { advanceSample, markSampleShipped, requestSample } from "@/server/services/samples";
import { SAMPLE_RESULT_KINDS, SAMPLE_STATUSES } from "@/lib/constants/enums";

const need = <T extends { id: string } | null>(u: T): { id: string } => {
  if (!u) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return u;
};
const pct = z
  .number()
  .min(0)
  .max(100)
  .nullable()
  .transform((v) => v ?? undefined)
  .optional();

export async function requestSampleAction(raw: unknown): Promise<ActionResult<{ code: string }>> {
  return runAction(
    {
      schema: z.object({ listingId: z.uuid() }),
      roles: ["FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const profileId = await getFarmerProfileId(db, need(user).id);
        const row = await requestSample(db, profileId, input.listingId);
        revalidatePath("/farmer/samples");
        return { code: row.sampleCode };
      },
    },
    raw,
  );
}

export async function markShippedAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        sampleId: z.uuid(),
        trackingNumber: z.string().trim().max(60).optional(),
      }),
      roles: ["FARMER"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const profileId = await getFarmerProfileId(db, need(user).id);
        await markSampleShipped(db, profileId, input.sampleId, input.trackingNumber || undefined);
        revalidatePath("/farmer/samples");
        return undefined;
      },
    },
    raw,
  );
}

export async function advanceSampleAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({
        sampleId: z.uuid(),
        to: z.enum(SAMPLE_STATUSES),
        result: z
          .object({
            kind: z.enum(SAMPLE_RESULT_KINDS),
            laboratory: z.string().trim().max(120).optional(),
            testWeight: pct,
            moisturePct: pct,
            proteinPct: pct,
            dockagePct: pct,
            note: z.string().trim().max(300).optional(),
          })
          .optional(),
      }),
      roles: ["ADMIN"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        await advanceSample(db, need(user), input.sampleId, input.to, input.result);
        revalidatePath("/admin/samples");
        revalidatePath("/farmer/samples");
        return undefined;
      },
    },
    raw,
  );
}
