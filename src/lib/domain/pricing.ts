import type { QuantityUnit } from "@/lib/constants/enums";
import { dec, toMoney, toQuantity, type DecimalInput } from "@/lib/money/decimal";
import { loadWeightLb } from "./freight";

/**
 * Client pricing (Nov 2026): buyers pay GrainHubb a transaction fee per SHORT TON purchased
 * (2,000 lb). Subscribers pay a lower rate; founding members get the subscription free for their
 * first months and pay the founding rate. Farmers and listings are always free.
 */
export const SHORT_TON_LB = 2000;

/**
 * The smallest fee we charge through the payment provider. PayPal accepts less, but processing
 * costs make smaller charges pointless. A fee that rounds to less than this, but is not zero, is
 * charged at this minimum so a tiny purchase can still check out.
 */
export const MIN_CARD_CHARGE = "0.50";

export const FEE_TIERS = ["STANDARD", "SUBSCRIBER", "FOUNDING"] as const;
export type FeeTier = (typeof FEE_TIERS)[number];

export const FEE_TIER_LABEL: Record<FeeTier, string> = {
  STANDARD: "Standard rate",
  SUBSCRIBER: "Subscriber rate",
  FOUNDING: "Founding member rate",
};

/** The per-ton rates an administrator sets. Decimal strings, e.g. "1.50". */
export interface FeeSchedule {
  standardPerTon: string;
  subscriberPerTon: string;
  foundingPerTon: string;
}

export const NO_FEES: FeeSchedule = {
  standardPerTon: "0",
  subscriberPerTon: "0",
  foundingPerTon: "0",
};

/** Short tons in an order quantity: hay is sold by the ton; grain uses its standard bushel weight. */
export function shortTons(commodity: string, quantity: DecimalInput, unit: QuantityUnit): string {
  if (unit === "TON") return toQuantity(quantity);
  return toQuantity(loadWeightLb(commodity, dec(quantity).toString(), unit).div(SHORT_TON_LB));
}

/** Fee = tons x rate, rounded to cents, with the provider's minimum charge for a non-zero fee. */
export function perTonFee(tons: DecimalInput, ratePerTon: DecimalInput): string {
  if (dec(tons).lte(0) || dec(ratePerTon).lte(0)) return "0.00";
  const fee = dec(tons).times(ratePerTon).toDecimalPlaces(2);
  return fee.lt(MIN_CARD_CHARGE) ? MIN_CARD_CHARGE : toMoney(fee);
}

/** Whether a buyer is currently a paying subscriber and/or inside their founding free period. */
export interface MembershipState {
  subscribed: boolean;
  founding: boolean;
}

/** Picks the cheapest rate the buyer qualifies for. */
export function resolveFeeTier(
  schedule: FeeSchedule,
  state: MembershipState,
): { tier: FeeTier; ratePerTon: string } {
  const options: { tier: FeeTier; ratePerTon: string }[] = [
    { tier: "STANDARD", ratePerTon: schedule.standardPerTon },
  ];
  if (state.subscribed) options.push({ tier: "SUBSCRIBER", ratePerTon: schedule.subscriberPerTon });
  if (state.founding) options.push({ tier: "FOUNDING", ratePerTon: schedule.foundingPerTon });
  return options.reduce((best, o) => (dec(o.ratePerTon).lt(best.ratePerTon) ? o : best));
}

/** Membership dates to the current state. A date in the future means "active until then". */
export function membershipState(
  m: { foundingUntil: Date | null; subscribedUntil: Date | null } | null | undefined,
  now: Date = new Date(),
): MembershipState {
  return {
    founding: !!m?.foundingUntil && m.foundingUntil > now,
    subscribed: !!m?.subscribedUntil && m.subscribedUntil > now,
  };
}

/** Adds calendar months, clamping to the last day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
