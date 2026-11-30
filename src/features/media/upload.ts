"use client";

import { createUploadTicketAction } from "./actions";
import { MAX_UPLOAD_BYTES, type MediaKind } from "@/lib/media";
import type { UploadedAssetInput } from "./schemas";

export interface UploadResult extends UploadedAssetInput {
  /** Cloudinary delivery URL, for an immediate preview. */
  url: string;
}

/** Checks a picked file before any network call; returns a message, or null when it is fine. */
export function checkImageFile(file: File): string | null {
  if (!file.type.startsWith("image/")) return "Choose an image file (JPG, PNG, WebP or HEIC).";
  if (file.size > MAX_UPLOAD_BYTES) return "That image is larger than 10 MB. Choose a smaller one.";
  return null;
}

/** Gets a signed ticket from our server, then sends the file straight to Cloudinary. */
export async function uploadImage(file: File, kind: MediaKind): Promise<UploadResult> {
  const problem = checkImageFile(file);
  if (problem) throw new Error(problem);

  const ticket = await createUploadTicketAction({ kind });
  if (!ticket.ok) throw new Error(ticket.error);

  const body = new FormData();
  for (const [k, v] of Object.entries(ticket.data.fields)) body.append(k, v);
  body.append("file", file);

  let res: Response;
  try {
    res = await fetch(ticket.data.uploadUrl, { method: "POST", body });
  } catch {
    throw new Error("Upload failed. Check your connection and try again.");
  }
  const json = (await res.json().catch(() => null)) as {
    public_id?: string;
    version?: number;
    signature?: string;
    secure_url?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !json?.public_id || !json.version || !json.signature || !json.secure_url) {
    const reason = json?.error?.message ?? "";
    throw new Error(
      /format/i.test(reason)
        ? "That file type is not supported. Use JPG, PNG, WebP or HEIC."
        : "Upload failed. Please try again.",
    );
  }
  return {
    publicId: json.public_id,
    version: json.version,
    signature: json.signature,
    url: json.secure_url,
  };
}
