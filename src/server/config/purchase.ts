import "server-only";
import { getEnv } from "@/env";
import type { PurchaseOptions } from "../services/orders";

/** Environment-driven purchase settings (reservation timeout, platform fee). */
export function purchaseOptions(): PurchaseOptions {
  const env = getEnv();
  return {
    reservationMinutes: env.RESERVATION_EXPIRY_MINUTES,
    offerReservationMinutes: env.OFFER_RESERVATION_EXPIRY_MINUTES,
    platformFeePercent: env.PLATFORM_FEE_PERCENT,
  };
}

/** The lab is a diagnostic tool: on by default in dev/test, off in production unless forced on. */
export function labEnabled(): boolean {
  const flag = process.env.DEV_LAB_ENABLED;
  if (flag === "1") return true;
  if (flag === "0") return false;
  return process.env.NODE_ENV !== "production";
}
