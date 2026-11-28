import "server-only";
import { getEnv } from "@/env";
import { db } from "../db";
import type { PurchaseOptions } from "../services/orders";
import { feeSchedule, getPricingSettings } from "../services/settings";

/**
 * Purchase settings: the reservation timeout comes from the environment; the per-ton fees are set
 * by an administrator (Settings page), with the client's launch pricing as defaults.
 */
export async function purchaseOptions(): Promise<PurchaseOptions> {
  const env = getEnv();
  return {
    reservationMinutes: env.RESERVATION_EXPIRY_MINUTES,
    fees: feeSchedule(await getPricingSettings(db)),
  };
}

/**
 * For actions that create an order. A zero fee is allowed (e.g. an admin waives the founding-period
 * fee): such an order is confirmed at checkout without a card payment.
 */
export const purchaseOptionsForCheckout = purchaseOptions;

/** The lab is a diagnostic tool: on by default in dev/test, off in production unless forced on. */
export function labEnabled(): boolean {
  const flag = process.env.DEV_LAB_ENABLED;
  if (flag === "1") return true;
  if (flag === "0") return false;
  return process.env.NODE_ENV !== "production";
}
