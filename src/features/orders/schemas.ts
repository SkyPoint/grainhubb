import { z } from "zod";
import { OFFER_STATUSES, ORDER_STATUSES } from "@/lib/constants/enums";
import { uuidSchema } from "@/features/listings/schemas";

const decimals = (max: number) => (v: number) => {
  const s = v.toString();
  if (s.includes("e")) return false;
  const frac = s.split(".")[1];
  return !frac || frac.length <= max;
};

const qty = z
  .number("Enter a quantity in bushels")
  .positive("Quantity must be greater than zero")
  .max(1_000_000_000, "Quantity is too large")
  .refine(decimals(3), "Use at most 3 decimal places");

/** The browser sends only listing + quantity. Price and totals are recomputed on the server. */
export const purchaseSchema = z.object({ listingId: uuidSchema, quantity: qty });

export const offerSchema = z.object({
  listingId: uuidSchema,
  pricePerBushel: z
    .number("Enter your offer price per bushel")
    .positive("Price must be greater than zero")
    .max(100_000)
    .refine(decimals(4), "Use at most 4 decimal places"),
  quantity: qty,
});

export const orderIdSchema = z.object({ orderId: uuidSchema });
export const offerIdSchema = z.object({ offerId: uuidSchema });
export const respondOfferSchema = z.object({
  offerId: uuidSchema,
  decision: z.enum(["ACCEPT", "DECLINE"]),
});

const page = z.coerce.number().int().min(1).max(10_000).catch(1);
const pageSize = z.coerce.number().int().min(5).max(50).catch(10);

export const orderListQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional().catch(undefined),
  page,
  pageSize,
});
export const offerListQuerySchema = z.object({
  status: z.enum(OFFER_STATUSES).optional().catch(undefined),
  listingId: uuidSchema.optional().catch(undefined),
  page,
  pageSize,
});
