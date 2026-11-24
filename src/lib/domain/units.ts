/** Hay and straw are sold by the ton; everything else by the bushel. Pure, so UI and server agree. */
export const isHay = (commodity: string): boolean => /\bhay\b|\bstraw\b/i.test(commodity);

export type Unit = "BUSHEL" | "TON";

export const unitFor = (commodity: string): Unit => (isHay(commodity) ? "TON" : "BUSHEL");

/** "bu" / "tons", for quantities. */
export const unitShort = (commodity: string): string => (isHay(commodity) ? "tons" : "bu");
/** "bushels" / "tons". */
export const unitPlural = (commodity: string): string => (isHay(commodity) ? "tons" : "bushels");
/** "bu" / "ton", for "$x / unit". */
export const perUnit = (commodity: string): string => (isHay(commodity) ? "ton" : "bu");
