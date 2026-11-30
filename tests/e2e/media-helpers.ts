import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Locator } from "@playwright/test";

/** A real, solid-colour PNG (no fixture files needed); each colour gives a distinct upload. */
export function makePng(rgb: [number, number, number], size = 48): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3)]);
  for (let x = 0; x < size; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const png = (name: string, rgb: [number, number, number]) => ({
  name,
  mimeType: "image/png",
  buffer: makePng(rgb),
});

/** The image is served from Cloudinary and actually decoded by the browser (CSP allowed it). */
export async function expectCloudinaryImage(img: Locator) {
  await expect(img).toHaveAttribute("src", /^https:\/\/res\.cloudinary\.com\//);
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
      timeout: 20_000,
    })
    .toBe(true);
}

/** Admin API access for checks and cleanup; credentials come from .env, as the app's do. */
function creds() {
  const text = readFileSync(".env", "utf8");
  const get = (k: string) => text.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim() ?? "";
  const cloud = get("CLOUDINARY_CLOUD_NAME");
  const auth = Buffer.from(`${get("CLOUDINARY_API_KEY")}:${get("CLOUDINARY_API_SECRET")}`);
  return { cloud, headers: { Authorization: `Basic ${auth.toString("base64")}` } };
}

export const cloudinaryConfigured = () => {
  try {
    return creds().cloud !== "";
  } catch {
    return false;
  }
};

/** Public id from a delivery URL (…/image/upload/[transform/]v123/<public id>[.ext]). */
export const publicIdOf = (url: string) =>
  url.replace(/^.*\/image\/upload\/(?:.*?\/)?v\d+\//, "").replace(/\.[a-z0-9]+$/i, "");

export async function cloudinaryHas(publicId: string): Promise<boolean> {
  const { cloud, headers } = creds();
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${cloud}/resources/image/upload/${publicId}`,
    { headers },
  );
  return res.status === 200;
}

export async function deleteE2EUploads() {
  const { cloud, headers } = creds();
  await fetch(
    `https://api.cloudinary.com/v1_1/${cloud}/resources/image/upload?prefix=grainhubb-e2e/`,
    { method: "DELETE", headers },
  );
}
