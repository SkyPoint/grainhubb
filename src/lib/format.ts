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

export const formatDate = (d: Date | string): string => dateFmt.format(new Date(d));
