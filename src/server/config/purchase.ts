import "server-only";
import { getEnv } from "@/env";
import { db } from "../db";
import { DomainError } from "../errors";
import type { PurchaseOptions } from "../services/orders";
import { getPlatformFee } from "../services/settings";

/**
 * Purchase settings: the reservation timeout comes from the environment; the platform fee is set by
 * an administrator (PLATFORM_FEE_PERCENT is only the default until they set one).
 */
export async function purchaseOptions(): Promise<PurchaseOptions> {
  const env = getEnv();
  const fee = await getPlatformFee(db, env.PLATFORM_FEE_PERCENT);
  return {
    reservationMinutes: env.RESERVATION_EXPIRY_MINUTES,
    platformFeePercent: fee.percent,
  };
}

/**
 * For actions that create an order. Checkout charges only the platform fee, so with no fee set there
 * is nothing to charge: refuse up front instead of reserving stock the buyer could never pay for.
 */
export async function purchaseOptionsForCheckout(): Promise<PurchaseOptions> {
  const opts = await purchaseOptions();
  if (!(opts.platformFeePercent > 0)) {
    throw new DomainError(
      "PURCHASES_UNAVAILABLE",
      "Purchases are not open yet. Please try again soon.",
    );
  }
  return opts;
}

/** The lab is a diagnostic tool: on by default in dev/test, off in production unless forced on. */
export function labEnabled(): boolean {
  const flag = process.env.DEV_LAB_ENABLED;
  if (flag === "1") return true;
  if (flag === "0") return false;
  return process.env.NODE_ENV !== "production";
}
