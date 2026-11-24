"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/actions/safe-action";
import { db } from "@/server/db";
import { DomainError } from "@/server/errors";
import {
  createComment,
  createPost,
  openThread,
  reportContent,
  resolveReport,
  sendMessage,
} from "@/server/services/community";
import { recordAudit } from "@/server/services/audit";
import {
  createCommentSchema,
  createPostSchema,
  openThreadSchema,
  reportSchema,
  resolveReportSchema,
  sendMessageSchema,
} from "./schemas";

const ALL = ["FARMER", "BUYER", "TRANSPORT", "ADMIN"] as const;
const need = <T extends { id: string } | null>(u: T): { id: string } => {
  if (!u) throw new DomainError("UNAUTHENTICATED", "Please sign in");
  return u;
};

export async function createPostAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(
    {
      schema: createPostSchema,
      roles: ALL,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        const id = await createPost(db, need(user).id, input);
        revalidatePath("/community");
        return { id };
      },
    },
    raw,
  );
}

export async function createCommentAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: createCommentSchema,
      roles: ALL,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        await createComment(db, need(user).id, input.postId, input.body);
        revalidatePath(`/community/${input.postId}`);
        return undefined;
      },
    },
    raw,
  );
}

export async function openThreadAction(raw: unknown): Promise<ActionResult<{ threadId: string }>> {
  return runAction(
    {
      schema: openThreadSchema,
      roles: ALL,
      rateLimit: "mutation",
      handler: async ({ input, user }) => ({
        threadId: await openThread(db, need(user).id, input.userId),
      }),
    },
    raw,
  );
}

export async function sendMessageAction(raw: unknown): Promise<ActionResult> {
  return runAction(
    {
      schema: sendMessageSchema,
      roles: ALL,
      rateLimit: "mutation",
      handler: async ({ input, user }) => {
        await sendMessage(db, need(user).id, input.threadId, input.body);
        revalidatePath(`/messages/${input.threadId}`);
        revalidatePath("/messages");
        return undefined;
      },
    },
    raw,
  );
}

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
        revalidatePath("/community");
        return undefined;
      },
    },
    raw,
  );
}
