import { z } from "zod";
import {
  ACCOUNT_STATUSES,
  LISTING_STATUSES,
  MODERATION_STATUSES,
  USER_ROLES,
} from "@/lib/constants/enums";

const page = z.coerce.number().int().min(1).max(10_000).catch(1);
const text = z.string().trim().max(100).optional().catch(undefined);

export const usersQuery = z.object({
  page,
  search: text,
  role: z.enum(USER_ROLES).optional().catch(undefined),
  status: z.enum(ACCOUNT_STATUSES).optional().catch(undefined),
});
export const listingsQuery = z.object({
  page,
  search: text,
  status: z.enum(LISTING_STATUSES).optional().catch(undefined),
});
export const reviewsQuery = z.object({
  page,
  status: z.enum(MODERATION_STATUSES).optional().catch(undefined),
});
export const pageQuery = z.object({ page });
export const auditQuery = z.object({ page, action: text });
export const ordersQuery = z.object({
  page,
  status: z.string().trim().max(30).optional().catch(undefined),
  view: z.enum(["in_process", "settled", "fee_unpaid"]).optional().catch(undefined),
});
export const statusQuery = z.object({
  page,
  status: z.string().trim().max(30).optional().catch(undefined),
});
