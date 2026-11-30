import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createUploadTicket,
  ownerPrefix,
  signParams,
  verifyUpload,
  type CloudinaryConfig,
} from "@/server/integrations/cloudinary";
import { imageUrl, initialsOf } from "@/lib/media";
import { listingPhotosSchema, uploadedAssetSchema } from "@/features/media/schemas";

const cfg: CloudinaryConfig = {
  cloudName: "demo",
  apiKey: "1234",
  apiSecret: "s3cret",
  folder: "grainhubb",
};
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

/** What Cloudinary itself returns: sha1 of "public_id=..&version=.." + secret. */
const cloudinarySignature = (publicId: string, version: number, secret = cfg.apiSecret) =>
  createHash("sha1").update(`public_id=${publicId}&version=${version}${secret}`).digest("hex");

describe("Cloudinary signing", () => {
  it("matches Cloudinary's documented example signature", () => {
    // https://cloudinary.com/documentation/authentication_signatures (example parameters)
    expect(
      signParams(
        {
          eager: "w_400,h_300,c_pad|w_260,h_200,c_crop",
          public_id: "sample_image",
          timestamp: 1315060510,
        },
        "abcd",
      ),
    ).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("sorts parameters and ignores empty values", () => {
    expect(signParams({ b: "2", a: "1", c: "" }, "x")).toBe(signParams({ a: "1", b: "2" }, "x"));
  });

  it("issues a ticket for a server-chosen public id inside the user's folder", () => {
    const t = createUploadTicket(cfg, "avatars", USER, 1_800_000_000_000);
    expect(t.uploadUrl).toBe("https://api.cloudinary.com/v1_1/demo/image/upload");
    expect(t.fields.public_id.startsWith(`grainhubb/avatars/${USER}/`)).toBe(true);
    expect(t.fields.timestamp).toBe("1800000000");
    expect(t.fields.api_key).toBe("1234");
    expect(t.fields.allowed_formats).toContain("jpg");
    const { api_key, signature, ...signed } = t.fields;
    void api_key;
    expect(signature).toBe(signParams(signed, cfg.apiSecret));
    // Every ticket names a fresh file, so one upload can never overwrite another.
    expect(createUploadTicket(cfg, "avatars", USER).fields.public_id).not.toBe(t.fields.public_id);
  });
});

describe("verifyUpload", () => {
  const publicId = `${ownerPrefix("grainhubb", "listings", USER)}abc`;

  it("accepts a genuine upload in the caller's folder and builds the delivery URL", () => {
    const v = verifyUpload(cfg, "listings", USER, {
      publicId,
      version: 17,
      signature: cloudinarySignature(publicId, 17),
    });
    expect(v).toEqual({
      publicId,
      url: `https://res.cloudinary.com/demo/image/upload/v17/${publicId}`,
    });
  });

  it("rejects a forged or tampered signature", () => {
    expect(
      verifyUpload(cfg, "listings", USER, {
        publicId,
        version: 18,
        signature: cloudinarySignature(publicId, 17),
      }),
    ).toBeNull();
    expect(
      verifyUpload(cfg, "listings", USER, {
        publicId,
        version: 17,
        signature: cloudinarySignature(publicId, 17, "wrong-secret"),
      }),
    ).toBeNull();
  });

  it("rejects another user's upload and the wrong kind of upload, even when genuine", () => {
    const sig = cloudinarySignature(publicId, 17);
    expect(
      verifyUpload(cfg, "listings", OTHER, { publicId, version: 17, signature: sig }),
    ).toBeNull();
    expect(
      verifyUpload(cfg, "avatars", USER, { publicId, version: 17, signature: sig }),
    ).toBeNull();
  });
});

describe("media helpers and schemas", () => {
  it("inserts delivery transformations only into Cloudinary URLs", () => {
    expect(imageUrl("https://res.cloudinary.com/demo/image/upload/v1/a/b", "thumb")).toBe(
      "https://res.cloudinary.com/demo/image/upload/c_fill,w_240,h_240,f_auto,q_auto/v1/a/b",
    );
    expect(imageUrl("https://example.com/x.jpg", "thumb")).toBe("https://example.com/x.jpg");
  });

  it("derives initials", () => {
    expect(initialsOf("Hartley Family Farms")).toBe("HF");
    expect(initialsOf("admin@grainhubb.local")).toBe("AG");
    expect(initialsOf("Jo")).toBe("JO");
  });

  it("validates uploaded asset references", () => {
    const ok = { publicId: "grainhubb/avatars/u/x", version: 1, signature: "a".repeat(40) };
    expect(uploadedAssetSchema.safeParse(ok).success).toBe(true);
    expect(uploadedAssetSchema.safeParse({ ...ok, publicId: "../../etc" }).success).toBe(false);
    expect(uploadedAssetSchema.safeParse({ ...ok, signature: "nope" }).success).toBe(false);
  });

  it("limits listings to six distinct photos", () => {
    const p = (i: number) => ({ publicId: `grainhubb/listings/u/${i}` });
    expect(listingPhotosSchema.safeParse([1, 2, 3, 4, 5, 6].map(p)).success).toBe(true);
    expect(listingPhotosSchema.safeParse([1, 2, 3, 4, 5, 6, 7].map(p)).success).toBe(false);
    expect(listingPhotosSchema.safeParse([p(1), p(1)]).success).toBe(false);
  });
});
