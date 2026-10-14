import Decimal from "decimal.js";

/** Decimal arithmetic for money and bushel quantities. Never use JS floats for these values. */
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export type DecimalInput = Decimal.Value;

export const dec = (v: DecimalInput): Decimal => new Decimal(v);

/** Round to cents and return the string stored in numeric(14,2) columns. */
export const toMoney = (v: DecimalInput): string => dec(v).toDecimalPlaces(2).toFixed(2);

/** Price per bushel keeps 4 decimals. */
export const toUnitPrice = (v: DecimalInput): string => dec(v).toDecimalPlaces(4).toFixed(4);

/** Quantity in bushels, 3 decimals. */
export const toQuantity = (v: DecimalInput): string => dec(v).toDecimalPlaces(3).toFixed(3);

export const formatUsd = (v: DecimalInput): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    dec(v).toDecimalPlaces(2).toNumber(),
  );

export { Decimal };
