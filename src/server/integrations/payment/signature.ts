import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook signing, Stripe-style: header "t=<unix seconds>,v1=<hex HMAC-SHA256>" where the HMAC
 * covers `${t}.${rawBody}`. Signing the timestamp too prevents replaying an old valid request.
 */
export function signPayload(
  secret: string,
  rawBody: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export type SignatureResult =
  { ok: true } | { ok: false; reason: "MISSING" | "MALFORMED" | "STALE" | "MISMATCH" };

export function verifySignature(input: {
  secret: string;
  rawBody: string;
  header: string | null;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): SignatureResult {
  if (!input.header) return { ok: false, reason: "MISSING" };
  const parts = Object.fromEntries(
    input.header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1 || !/^[0-9a-f]{64}$/i.test(v1))
    return { ok: false, reason: "MALFORMED" };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (input.toleranceSeconds ?? 300)) return { ok: false, reason: "STALE" };

  const expected = createHmac("sha256", input.secret).update(`${t}.${input.rawBody}`).digest();
  const given = Buffer.from(v1, "hex");
  // Constant-time comparison so the signature cannot be guessed byte by byte.
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? { ok: true }
    : { ok: false, reason: "MISMATCH" };
}
