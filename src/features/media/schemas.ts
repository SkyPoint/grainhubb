import { z } from "zod";
import { MAX_LISTING_PHOTOS, MEDIA_KINDS } from "@/lib/media";

/** What the browser hands back after uploading: Cloudinary's own response fields, verified server-side. */
export const uploadedAssetSchema = z.object({
  publicId: z
    .string()
    .min(1)
    .max(300)
    .regex(/^[A-Za-z0-9_\-/]+$/, "Invalid image reference"),
  version: z.number().int().positive(),
  signature: z.string().regex(/^[0-9a-f]{40}$/, "Invalid image signature"),
});
export type UploadedAssetInput = z.infer<typeof uploadedAssetSchema>;

export const uploadTicketSchema = z.object({ kind: z.enum(MEDIA_KINDS) });

/**
 * A listing photo in the form: either one already saved on the listing (publicId only) or a fresh
 * upload (with Cloudinary's signature). The server re-checks both against its own records.
 */
export const listingPhotoInputSchema = z.object({
  publicId: uploadedAssetSchema.shape.publicId,
  version: uploadedAssetSchema.shape.version.optional(),
  signature: uploadedAssetSchema.shape.signature.optional(),
});
export type ListingPhotoInput = z.infer<typeof listingPhotoInputSchema>;

export const listingPhotosSchema = z
  .array(listingPhotoInputSchema)
  .max(MAX_LISTING_PHOTOS, `Add at most ${MAX_LISTING_PHOTOS} photos`)
  .refine(
    (v) => new Set(v.map((p) => p.publicId)).size === v.length,
    "Each photo can be added once",
  );
