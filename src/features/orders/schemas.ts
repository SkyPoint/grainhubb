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
  .number("Enter a quantity")
  .positive("Quantity must be greater than zero")
  .max(1_000_000_000, "Quantity is too large")
  .refine(decimals(3), "Use at most 3 decimal places");

/** The browser sends only listing + quantity. Price and totals are recomputed on the server. */
export const purchaseSchema = z.object({ listingId: uuidSchema, quantity: qty });

export const offerSchema = z.object({
  listingId: uuidSchema,
  pricePerBushel: z
    .number("Enter your offer price")
    .positive("Price must be greater than zero")
    .max(100_000)
    .refine(decimals(4), "Use at most 4 decimal places"),
  quantity: qty,
});

const requiredText = (label: string, max: number) =>
  z
    .string(`Enter the ${label}`)
    .trim()
    .min(1, `Enter the ${label}`)
    .max(max, `${label} is too long`);

/** Where the buyer wants the grain delivered: what carriers need to price the haul. */
export const deliveryDestinationSchema = z.object({
  addressLine: requiredText("delivery address", 160),
  city: requiredText("city", 80),
  state: requiredText("state", 40),
  postalCode: z
    .string("Enter the ZIP code")
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit ZIP code"),
});
export type DeliveryDestinationInput = z.infer<typeof deliveryDestinationSchema>;

export const requestFreightSchema = z.object({
  orderId: uuidSchema,
  destination: deliveryDestinationSchema,
});

export const orderIdSchema = z.object({ orderId: uuidSchema });
export const offerIdSchema = z.object({ offerId: uuidSchema });
export const respondOfferSchema = z.object({
  offerId: uuidSchema,
  decision: z.enum(["ACCEPT", "DECLINE"]),
});

const page = z.coerce.number().int().min(1).max(10_000).catch(1);
const pageSize = z.coerce.number().int().min(5).max(50).catch(10);

export const freightQuotesQuerySchema = z.object({
  view: z.enum(["all", "open", "chosen"]).catch("all"),
  page,
  pageSize,
});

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

/** The invoice amount is never sent from the browser: the server uses the order's grain total. */
export const sendInvoiceSchema = z.object({
  orderId: uuidSchema,
  paymentInstructions: z
    .string()
    .trim()
    .min(10, "Tell the buyer how to pay you (bank details, cheque, etc.)")
    .max(1000, "Keep this under 1000 characters"),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date")
    .nullable(),
});
