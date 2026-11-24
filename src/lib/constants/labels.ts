import type { PricingMethod, QuantityUnit, SellerType, SpecStatus } from "@/lib/constants/enums";

export const SPEC_STATUS_LABEL: Record<SpecStatus, string> = {
  NOT_VERIFIED: "Not verified",
  SELF_REPORTED: "Self-reported",
  SAMPLE_TESTED: "Sample tested",
  OFFICIALLY_INSPECTED: "Officially inspected",
};

export const SPEC_STATUS_HELP: Record<SpecStatus, string> = {
  NOT_VERIFIED: "No specifications have been entered or confirmed.",
  SELF_REPORTED: "The seller entered these specs. GrainHubb has not tested them.",
  SAMPLE_TESTED: "A submitted sample was tested by GrainHubb or a testing partner.",
  OFFICIALLY_INSPECTED: "Official inspection documentation was provided.",
};

export const SPEC_STATUS_COLOR: Record<SpecStatus, string> = {
  NOT_VERIFIED: "default",
  SELF_REPORTED: "gold",
  SAMPLE_TESTED: "blue",
  OFFICIALLY_INSPECTED: "green",
};

export const SELLER_TYPE_LABEL: Record<SellerType, string> = {
  FARMER: "Farmer",
  BROKER: "Grain broker",
  BUYER_SELLER: "Grain buyer / seller",
  OTHER: "Other business",
};

export const PRICING_METHOD_LABEL: Record<PricingMethod, string> = {
  FLAT: "Flat rate (whole load)",
  PER_BUSHEL: "Per bushel",
  PER_TON: "Per ton",
  PER_CWT: "Per hundredweight (cwt)",
};

export const UNIT_LABEL: Record<QuantityUnit, { short: string; long: string; per: string }> = {
  BUSHEL: { short: "bu", long: "bushels", per: "bushel" },
  TON: { short: "tons", long: "tons", per: "ton" },
};

export const HAY_TYPES = [
  "Alfalfa",
  "Grass hay",
  "Alfalfa/grass mix",
  "Timothy",
  "Straw",
  "Other",
] as const;

export const BALE_TYPES = [
  "Small square",
  "Large square (3x3 / 3x4)",
  "Large square (4x4)",
  "Round (4x5)",
  "Round (5x5)",
  "Round (5x6)",
] as const;
