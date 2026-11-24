const quantityFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const dateFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

/** "25,000 bu" from a numeric string like "25000.000". */
export const formatBushels = (v: string | number): string => `${quantityFmt.format(Number(v))} bu`;

/** "$4.75 / bu" - at least 2 decimals, up to 4 when the price needs them. */
export function formatPricePerBushel(v: string | number): string {
  const fixed = Number(v).toFixed(4);
  const [whole, frac = ""] = fixed.split(".");
  const trimmed = frac.replace(/0+$/, "").padEnd(2, "0");
  return `$${whole}.${trimmed} / bu`;
}

type Unit = "BUSHEL" | "TON";

/** "25,000 bu" or "120 tons", by the listing's unit. */
export const formatQty = (v: string | number, unit: Unit = "BUSHEL"): string =>
  unit === "TON" ? `${quantityFmt.format(Number(v))} tons` : formatBushels(v);

/** "$4.75 / bu" or "$180.00 / ton", by the listing's unit. */
export function formatPricePerUnit(v: string | number, unit: Unit = "BUSHEL"): string {
  if (unit === "BUSHEL") return formatPricePerBushel(v);
  return `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} / ton`;
}

export const formatDate = (d: Date | string): string => dateFmt.format(new Date(d));

import { unitFor } from "@/lib/domain/units";

/** Quantity in the unit that commodity is sold by (bushels for grain, tons for hay). */
export const formatQtyFor = (commodity: string, v: string | number): string =>
  formatQty(v, unitFor(commodity));

/** Price in the unit that commodity is sold by. */
export const formatPriceFor = (commodity: string, v: string | number): string =>
  formatPricePerUnit(v, unitFor(commodity));
