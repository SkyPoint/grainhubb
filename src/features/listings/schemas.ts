import { z } from "zod";
import { LISTING_STATUSES, SPEC_STATUSES } from "@/lib/constants/enums";
import { listingPhotosSchema } from "@/features/media/schemas";

const decimals = (max: number) => (v: number) => {
  const s = v.toString();
  if (s.includes("e")) return false;
  const frac = s.split(".")[1];
  return !frac || frac.length <= max;
};

const optionalPct = (label: string, max = 100) =>
  z
    .number(`Enter ${label} as a number`)
    .min(0, "Cannot be negative")
    .max(max, `Cannot exceed ${max}`)
    .refine(decimals(2), "Use at most 2 decimal places")
    .nullable()
    .transform((v) => v ?? undefined)
    .optional();

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || undefined)
    .optional();

export const listingFormSchema = z
  .object({
    commodityType: z.string().trim().min(2, "Commodity is required").max(60),
    gradeQuality: z.string().trim().min(1, "Grade / quality is required").max(60),
    totalQuantity: z
      .number("Enter the quantity")
      .positive("Quantity must be greater than zero")
      .max(1_000_000_000, "Quantity is too large")
      .refine(decimals(3), "Use at most 3 decimal places"),
    askingPricePerBushel: z
      .number("Enter the asking price")
      .positive("Price must be greater than zero")
      .max(100_000, "Price is too large")
      .refine(decimals(4), "Use at most 4 decimal places"),
    /** Seller-set minimum bushels per purchase (optional). */
    minPurchaseQuantity: z
      .number("Enter a number")
      .positive("Minimum must be greater than zero")
      .max(1_000_000_000)
      .refine(decimals(3), "Use at most 3 decimal places")
      .nullable()
      .transform((v) => v ?? undefined)
      .optional(),
    /** Spec sheet. Entering any makes the listing "Self-reported"; admins can upgrade the status. */
    testWeight: optionalPct("test weight", 100),
    moisturePct: optionalPct("moisture"),
    proteinPct: optionalPct("protein"),
    dockagePct: optionalPct("dockage"),
    /** Hay only. */
    hayType: nullableText(60),
    baleType: nullableText(60),
    baleCount: z
      .number("Enter a whole number of bales")
      .int("Bales must be a whole number")
      .positive("Must be greater than zero")
      .max(10_000_000)
      .nullable()
      .transform((v) => v ?? undefined)
      .optional(),
    location: z.string().trim().min(2, "Location is required").max(120),
    pickupAvailability: z.string().trim().min(2, "Pickup availability is required").max(200),
    notes: z
      .string()
      .trim()
      .max(1000, "Notes are limited to 1000 characters")
      .transform((v) => v || undefined)
      .optional(),
    /** Ordered photos (first = cover). Omitted = leave the listing's photos as they are. */
    photos: listingPhotosSchema.optional(),
  })
  .refine((v) => v.minPurchaseQuantity === undefined || v.minPurchaseQuantity <= v.totalQuantity, {
    path: ["minPurchaseQuantity"],
    message: "Minimum purchase cannot exceed the listing quantity",
  });
export type ListingFormInput = z.infer<typeof listingFormSchema>;

export const uuidSchema = z.uuid();

export const updateListingSchema = z.object({
  listingId: uuidSchema,
  values: listingFormSchema,
});

export const setSpecStatusSchema = z.object({
  listingId: uuidSchema,
  status: z.enum(SPEC_STATUSES),
  note: z.string().trim().max(300).optional(),
});

export const cancelListingSchema = z.object({ listingId: uuidSchema });

const pageParam = z.coerce.number().int().min(1).max(10_000).catch(1);
const optionalNumber = z.preprocess(
  (v) => (v === "" || v === undefined || v === null ? undefined : Number(v)),
  z.number().nonnegative().max(1_000_000_000).optional().catch(undefined),
);
const optionalText = z
  .string()
  .trim()
  .max(80)
  .optional()
  .catch(undefined)
  .transform((v) => v || undefined);

export const MARKETPLACE_SORTS = ["newest", "price_asc", "price_desc", "quantity_desc"] as const;
export type MarketplaceSort = (typeof MARKETPLACE_SORTS)[number];

/** Parsed from URL search params; invalid values fall back to defaults instead of erroring. */
export const marketplaceQuerySchema = z.object({
  q: optionalText,
  commodity: optionalText,
  grade: optionalText,
  location: optionalText,
  minPrice: optionalNumber,
  maxPrice: optionalNumber,
  minQuantity: optionalNumber,
  sort: z.enum(MARKETPLACE_SORTS).catch("newest"),
  page: pageParam,
  pageSize: z.coerce.number().int().min(6).max(48).catch(12),
});
export type MarketplaceQuery = z.infer<typeof marketplaceQuerySchema>;

export const farmerListQuerySchema = z.object({
  status: z.enum(LISTING_STATUSES).optional().catch(undefined),
  page: pageParam,
  pageSize: z.coerce.number().int().min(5).max(50).catch(10),
});
export type FarmerListQuery = z.infer<typeof farmerListQuerySchema>;

/** Flattens Next.js searchParams (string | string[]) to first values. */
export function firstParams(sp: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}
