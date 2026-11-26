"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import { reportContent, resolveReport } from "@/server/services/community";
import { recordAudit } from "@/server/services/audit";
import { reportSchema, resolveReportSchema } from "./schemas";

const ALL = ["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const;
const need = <T extends { id: string } | null>(u: T): { id: string } => {
  if (!u) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return u;
};

export async function reportContentAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: reportSchema,
      roles: ALL,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const u = need(user);
        await reportContent(db, u.id, input);
        await recordAudit(db, {
          actorUserId: u.id,
          action: "report.created",
          entityType: input.targetType.toLowerCase(),
          entityId: input.targetId,
        });
        revalidatePath("/admin/reports");
        return undefined;
      },
    },
    raw,
  );
}

export async function resolveReportAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: resolveReportSchema,
      roles: ["ADMIN"],
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        await resolveReport(db, need(user), input.reportId, input.decision, input.note);
        revalidatePath("/admin/reports");
        return undefined;
      },
    },
    raw,
  );
}
