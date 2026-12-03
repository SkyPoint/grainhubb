import { dec, Decimal } from "@/lib/money/decimal";
import type { PricingMethod, QuantityUnit } from "@/lib/constants/enums";

/** Standard legal bushel weights (lb). Used only to convert a carrier's weight-based rate to a total. */
const BUSHEL_LB: Record<string, number> = {
  wheat: 60,
  soybeans: 60,
  soybean: 60,
  "green peas": 60,
  peas: 60,
  lentils: 60,
  corn: 56,
  sorghum: 56,
  rye: 56,
  flax: 56,
  canola: 50,
  barley: 48,
  sunflowers: 25,
  oats: 32,
};
export const DEFAULT_BUSHEL_LB = 56;

export function bushelWeightLb(commodity: string): number {
  return BUSHEL_LB[commodity.trim().toLowerCase()] ?? DEFAULT_BUSHEL_LB;
}

/** Approximate hauled weight in pounds for an order quantity. */
export function loadWeightLb(commodity: string, quantity: string, unit: QuantityUnit): Decimal {
  return unit === "TON" ? dec(quantity).mul(2000) : dec(quantity).mul(bushelWeightLb(commodity));
}

export interface RateBasis {
  commodity: string;
  quantity: string;
  unit: QuantityUnit;
}

/** Total quote for a rate under a pricing method. FLAT: the rate is the total. */
export function quoteTotal(method: PricingMethod, rate: Decimal.Value, basis: RateBasis): Decimal {
  const r = dec(rate);
  switch (method) {
    case "FLAT":
      return r;
    case "PER_BUSHEL": {
      const bushels =
        basis.unit === "BUSHEL"
          ? dec(basis.quantity)
          : loadWeightLb(basis.commodity, basis.quantity, basis.unit).div(
              bushelWeightLb(basis.commodity),
            );
      return r.mul(bushels);
    }
    case "PER_TON":
      return r.mul(loadWeightLb(basis.commodity, basis.quantity, basis.unit).div(2000));
    case "PER_CWT":
      return r.mul(loadWeightLb(basis.commodity, basis.quantity, basis.unit).div(100));
  }
}

const RATE_UNIT: Record<Exclude<PricingMethod, "FLAT">, string> = {
  PER_BUSHEL: "bushel",
  PER_TON: "ton",
  PER_CWT: "cwt",
};

const dollars = (v: Decimal.Value, maxDecimals: number) =>
  `$${Number(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals,
  })}`;

export interface QuoteRate {
  quotedAmount: string;
  pricingMethod?: PricingMethod | null;
  rate?: string | null;
}

/** True when the carrier quoted per bushel / ton / cwt (not a flat price for the whole load). */
export const isPerUnitQuote = (q: QuoteRate): boolean =>
  !!q.pricingMethod && q.pricingMethod !== "FLAT" && q.rate != null;

/**
 * How a carrier's quote reads to the buyer: the rate they quoted ("$3.20 / bushel") rather than
 * the load total. Flat quotes, and legacy rows without a rate, read as the total ("$3,000.00 flat").
 */
export function quoteRateLabel(q: QuoteRate): string {
  if (!isPerUnitQuote(q)) return `${dollars(q.quotedAmount, 2)} flat`;
  return `${dollars(q.rate!, 4)} / ${RATE_UNIT[q.pricingMethod as keyof typeof RATE_UNIT]}`;
}

/** The load total, for the small print under a per-unit rate: "$3,000.00 total". */
export const quoteTotalLabel = (q: QuoteRate): string => `${dollars(q.quotedAmount, 2)} total`;
