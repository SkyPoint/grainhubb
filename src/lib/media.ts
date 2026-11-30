/** Client-safe media helpers (no secrets): kinds, limits and Cloudinary delivery transformations. */

export const MEDIA_KINDS = ["avatars", "listings"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Cloudinary's per-image limit on the free plan; checked in the browser before uploading. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_LISTING_PHOTOS = 6;
export const ACCEPTED_IMAGE_TYPES =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif";

/** Named sizes. f_auto/q_auto let Cloudinary pick WebP/AVIF and a sensible quality per browser. */
const PRESETS = {
  avatar: "c_fill,g_face,w_160,h_160,f_auto,q_auto",
  card: "c_fill,w_640,h_400,f_auto,q_auto",
  thumb: "c_fill,w_240,h_240,f_auto,q_auto",
  full: "c_limit,w_1600,h_1600,f_auto,q_auto",
} as const;
export type ImagePreset = keyof typeof PRESETS;

/** Inserts a delivery transformation into a stored Cloudinary URL; other URLs pass through. */
export function imageUrl(url: string, preset: ImagePreset): string {
  const marker = "/image/upload/";
  const at = url.indexOf(marker);
  if (!url.startsWith("https://res.cloudinary.com/") || at < 0) return url;
  const cut = at + marker.length;
  return `${url.slice(0, cut)}${PRESETS[preset]}/${url.slice(cut)}`;
}

/** Two-letter fallback shown when someone has no profile picture. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
