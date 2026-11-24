"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { PROSPECT_INTEREST, PROSPECT_SEGMENTS } from "@/lib/constants/prospects";
import { createProspect, deleteProspect, updateProspect } from "@/server/services/prospects";

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);
const date = z
  .string()
  .optional()
  .transform((v) => (v ? new Date(v) : undefined))
  .refine((d) => !d || !Number.isNaN(d.getTime()), "Invalid date");

const prospectSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  organization: opt(120),
  segment: z.enum(PROSPECT_SEGMENTS),
  phone: opt(40),
  email: opt(160),
  interest: z.enum(PROSPECT_INTEREST),
  lastContactedAt: date,
  followUpAt: date,
  nextStep: opt(300),
  notes: opt(1000),
});

const base = { roles: ["ADMIN"] as const, rateLimit: "mutation" as const };

export async function saveProspectAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: prospectSchema.extend({ id: z.uuid().optional(), done: z.boolean().optional() }),
      ...base,
      handler: async ({ input }) => {
        const { id, ...rest } = input;
        if (id) await updateProspect(db, id, rest);
        else await createProspect(db, rest);
        revalidatePath("/admin/prospects");
        return undefined;
      },
    },
    raw,
  );
}

export async function deleteProspectAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: z.object({ id: z.uuid() }),
      ...base,
      handler: async ({ input }) => {
        await deleteProspect(db, input.id);
        revalidatePath("/admin/prospects");
        return undefined;
      },
    },
    raw,
  );
}
