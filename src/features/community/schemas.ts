import { z } from "zod";
import { REPORT_TARGET_TYPES } from "@/lib/constants/enums";

const text = (label: string, min: number, max: number) =>
  z.string().trim().min(min, `${label} is required`).max(max, `${label} is too long (max ${max})`);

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
