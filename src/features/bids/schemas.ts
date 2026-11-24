import { z } from "zod";
import { BID_STATUSES, PRICING_METHODS } from "@/lib/constants/enums";
import { uuidSchema } from "@/features/listings/schemas";

const decimals = (max: number) => (v: number) => {
  const s = v.toString();
  if (s.includes("e")) return false;
  const frac = s.split(".")[1];
  return !frac || frac.length <= max;
};

/**
 * The company sets its own price: there is no mileage/weight formula anywhere in GrainHubb.
 * A bid quotes one paid order: the bushels bought, from the seller's pickup to the buyer's
 * destination.
 */
export const bidFormSchema = z
  .object({
    /** Flat rate = the total for the load. Kept as the plain-amount field for flat quotes. */
    quotedAmount: z
      .number("Enter your quoted amount")
      .positive("Amount must be greater than zero")
      .max(10_000_000, "Amount is too large")
      .refine(decimals(2), "Use at most 2 decimal places")
      .optional(),
    /** How the carrier prices the haul; the server turns `rate` into the load total. */
    pricingMethod: z.enum(PRICING_METHODS).default("FLAT"),
    rate: z
      .number("Enter your rate")
      .positive("Rate must be greater than zero")
      .max(1_000_000, "Rate is too large")
      .refine(decimals(4), "Use at most 4 decimal places")
      .optional(),
    notes: z
      .string()
      .trim()
      .max(500, "Notes are limited to 500 characters")
      .transform((v) => v || undefined)
      .optional(),
  })
  .refine((v) => v.rate !== undefined || v.quotedAmount !== undefined, {
    path: ["rate"],
    message: "Enter your rate",
  });
export type BidFormInput = z.input<typeof bidFormSchema>;

export const placeBidSchema = z.object({ orderId: uuidSchema, values: bidFormSchema });
export const updateBidSchema = z.object({ bidId: uuidSchema, values: bidFormSchema });
export const withdrawBidSchema = z.object({ bidId: uuidSchema });

export const myBidsQuerySchema = z.object({
  status: z.enum(BID_STATUSES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(50).catch(10),
});
export type MyBidsQuery = z.infer<typeof myBidsQuerySchema>;

export const freightLoadsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(5).max(50).catch(10),
});
export type FreightLoadsQuery = z.infer<typeof freightLoadsQuerySchema>;
