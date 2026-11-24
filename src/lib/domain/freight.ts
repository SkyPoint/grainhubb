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
