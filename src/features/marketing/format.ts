import { formatBushels, formatPricePerBushel } from "@/lib/format";

export type ThumbKind = "corn" | "soy" | "wheat" | "grain";

/** Picks a thumbnail for a free-text commodity name (farmers may type any commodity). */
export function thumbKind(commodity: string): ThumbKind {
  const c = commodity.toLowerCase();
  if (c.includes("corn") || c.includes("maize")) return "corn";
  if (c.includes("soy")) return "soy";
  if (c.includes("wheat")) return "wheat";
  return "grain";
}

/** "$4.75" (the "/ bu" is shown separately in the UI). */
export const priceLabel = (v: string | number): string =>
  formatPricePerBushel(v).replace(" / bu", "");

export const bushelsLabel = (v: string | number): string => formatBushels(v);

/** Plural helper for counts shown in the UI. */
export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
