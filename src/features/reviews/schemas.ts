import { z } from "zod";
import { REVIEW_TARGET_TYPES } from "@/lib/constants/enums";
import { uuidSchema } from "@/features/listings/schemas";

export const reviewSchema = z.object({
  orderId: uuidSchema,
  targetType: z.enum(REVIEW_TARGET_TYPES),
  rating: z.number("Choose a rating").int().min(1, "Choose a rating").max(5),
  comment: z
    .string()
    .trim()
    .max(1000, "Comments are limited to 1000 characters")
    .transform((v) => v || undefined)
    .optional(),
});
