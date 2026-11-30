import "server-only";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/env";
import { logger } from "../logging/logger";
import type { MediaKind } from "@/lib/media";

/**
 * Cloudinary, without the SDK: the browser uploads straight to Cloudinary with parameters this
 * server signed (so large phone photos never pass through our functions), and the upload response
 * comes back with Cloudinary's own signature, which we verify before saving anything.
 *
 * Signing rule (Cloudinary "authentication signatures"): sort the parameters by name, join them as
 * `k=v` with `&`, append the API secret and take the SHA-1 hex digest.
 */

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
}

/** Null when Cloudinary is not configured; uploads are then switched off everywhere. */
export function cloudinaryConfig(): CloudinaryConfig | null {
  const env = getEnv();
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return null;
  }
  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
    folder: env.CLOUDINARY_FOLDER,
  };
}

export const mediaEnabled = () => cloudinaryConfig() !== null;

export function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1")
    .update(toSign + apiSecret)
    .digest("hex");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Every file a user uploads lives under a folder that names them: `<root>/<kind>/<userId>/`. */
export const ownerPrefix = (folder: string, kind: MediaKind, userId: string) =>
  `${folder}/${kind}/${userId}/`;

/** Formats accepted at upload (Cloudinary rejects anything else before storing it). */
export const ALLOWED_FORMATS = "jpg,jpeg,png,webp,heic,heif,avif";
/** Incoming transformation: originals are capped at this size, so storage stays bounded. */
const INCOMING: Record<MediaKind, string> = {
  avatars: "c_limit,w_800,h_800",
  listings: "c_limit,w_2000,h_2000",
};

export interface UploadTicket {
  uploadUrl: string;
  fields: Record<string, string>;
}

/** Signed parameters for ONE upload to a server-chosen, user-scoped public id. */
export function createUploadTicket(
  cfg: CloudinaryConfig,
  kind: MediaKind,
  userId: string,
  now = Date.now(),
): UploadTicket {
  const params = {
    allowed_formats: ALLOWED_FORMATS,
    public_id: `${ownerPrefix(cfg.folder, kind, userId)}${randomUUID()}`,
    tags: `${cfg.folder},${kind}`,
    timestamp: String(Math.floor(now / 1000)),
    transformation: INCOMING[kind],
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/upload`,
    fields: { ...params, api_key: cfg.apiKey, signature: signParams(params, cfg.apiSecret) },
  };
}

export interface UploadedAsset {
  publicId: string;
  version: number;
  signature: string;
}

export interface VerifiedAsset {
  publicId: string;
  url: string;
}

export const deliveryUrl = (cloudName: string, publicId: string, version: number) =>
  `https://res.cloudinary.com/${cloudName}/image/upload/v${version}/${publicId}`;

/**
 * Proves an upload is genuine (Cloudinary signed `public_id` + `version` with our secret) and that
 * it sits in the caller's own folder. Returns the URL to store, or null if either check fails.
 */
export function verifyUpload(
  cfg: CloudinaryConfig,
  kind: MediaKind,
  userId: string,
  asset: UploadedAsset,
): VerifiedAsset | null {
  if (!asset.publicId.startsWith(ownerPrefix(cfg.folder, kind, userId))) return null;
  const expected = signParams({ public_id: asset.publicId, version: asset.version }, cfg.apiSecret);
  if (!safeEqual(expected, asset.signature)) return null;
  return {
    publicId: asset.publicId,
    url: deliveryUrl(cfg.cloudName, asset.publicId, asset.version),
  };
}

/**
 * Deletes stored images (replaced avatars, removed listing photos). Best effort: a failure is
 * logged and never blocks the user's change; the orphan can be cleaned up from the Cloudinary console.
 */
export async function destroyImages(publicIds: string[]): Promise<void> {
  const cfg = cloudinaryConfig();
  if (!cfg || publicIds.length === 0) return;
  await Promise.all(
    publicIds.map(async (publicId) => {
      const params = {
        invalidate: "true",
        public_id: publicId,
        timestamp: String(Math.floor(Date.now() / 1000)),
      };
      const body = new URLSearchParams({
        ...params,
        api_key: cfg.apiKey,
        signature: signParams(params, cfg.apiSecret),
      });
      try {
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/image/destroy`, {
          method: "POST",
          body,
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) logger.warn({ publicId, status: res.status }, "cloudinary destroy failed");
      } catch (err) {
        logger.warn({ err, publicId }, "cloudinary destroy failed");
      }
    }),
  );
}
