import { z } from "zod";
import { DISCUSSION_CATEGORIES, REPORT_TARGET_TYPES } from "@/lib/constants/enums";

const text = (label: string, min: number, max: number) =>
  z.string().trim().min(min, `${label} is required`).max(max, `${label} is too long (max ${max})`);

export const createPostSchema = z.object({
  category: z.enum(DISCUSSION_CATEGORIES),
  title: text("Title", 4, 120),
  body: text("Post", 10, 4000),
});
export const createCommentSchema = z.object({ postId: z.uuid(), body: text("Comment", 1, 2000) });
export const sendMessageSchema = z.object({ threadId: z.uuid(), body: text("Message", 1, 2000) });
export const openThreadSchema = z.object({ userId: z.uuid() });
export const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.uuid(),
  reason: text("Reason", 5, 500),
});
export const resolveReportSchema = z.object({
  reportId: z.uuid(),
  decision: z.enum(["ACTION", "DISMISS"]),
  note: z.string().trim().max(500).optional(),
});
