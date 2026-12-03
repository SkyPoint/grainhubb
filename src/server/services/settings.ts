import { inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { recordAudit } from "./audit";
import type { FeeSchedule } from "@/lib/domain/pricing";
import { dec, toMoney } from "@/lib/money/decimal";

type Db = NodePgDatabase<Record<string, unknown>>;

/**
 * Admin-editable pricing. Defaults follow the client's launch pricing (Nov 2026); an administrator
 * can change any of them on the Settings page. Billing for subscriptions is handled by admins for
 * launch (see services/memberships), so the subscription prices are shown to users, not charged here.
 */
export interface PricingSettings {
  /** Fee per short ton for buyers without a subscription. */
  standardFeePerTon: string;
  /** Fee per short ton for buyers with a paid subscription. */
  subscriberFeePerTon: string;
  /** Fee per short ton for founding buyers during their free months. */
  foundingFeePerTon: string;
  /** Buyer subscription, per month. */
  buyerSubscriptionMonthly: string;
  /** Transportation company subscription, per month. Null: not announced yet. */
  transportSubscriptionMonthly: string | null;
  /** When on, a carrier needs an active subscription (or founding period) to place new bids. */
  transportSubscriptionRequired: boolean;
  /** While open, every new buyer and transportation company becomes a founding member at sign-up. */
  foundingProgramOpen: boolean;
  /** How long the founding free period lasts. */
  foundingMonths: number;
  updatedAt: Date | null;
}

export const PRICING_DEFAULTS: Omit<PricingSettings, "updatedAt"> = {
  standardFeePerTon: "1.50",
  subscriberFeePerTon: "0.75",
  foundingFeePerTon: "0.75",
  buyerSubscriptionMonthly: "29.00",
  transportSubscriptionMonthly: null,
  transportSubscriptionRequired: false,
  foundingProgramOpen: true,
  foundingMonths: 3,
};

type Key = Exclude<keyof PricingSettings, "updatedAt">;

const KEYS: Record<Key, string> = {
  standardFeePerTon: "fee_per_ton_standard",
  subscriberFeePerTon: "fee_per_ton_subscriber",
  foundingFeePerTon: "fee_per_ton_founding",
  buyerSubscriptionMonthly: "buyer_subscription_monthly",
  transportSubscriptionMonthly: "transport_subscription_monthly",
  transportSubscriptionRequired: "transport_subscription_required",
  foundingProgramOpen: "founding_program_open",
  foundingMonths: "founding_months",
};

const MONEY_KEYS = [
  "standardFeePerTon",
  "subscriberFeePerTon",
  "foundingFeePerTon",
  "buyerSubscriptionMonthly",
] as const;

function parse(key: Key, raw: string | undefined): PricingSettings[Key] {
  const fallback = PRICING_DEFAULTS[key];
  if (raw === undefined) return fallback;
  switch (key) {
    case "transportSubscriptionRequired":
    case "foundingProgramOpen":
      return raw === "true";
    case "foundingMonths": {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : fallback;
    }
    case "transportSubscriptionMonthly":
      return raw === "" ? null : Number.isFinite(Number(raw)) ? toMoney(raw) : fallback;
    default:
      return Number.isFinite(Number(raw)) && Number(raw) >= 0 ? toMoney(raw) : fallback;
  }
}

export async function getPricingSettings(db: Db): Promise<PricingSettings> {
  const rows = await db
    .select()
    .from(s.platformSettings)
    .where(inArray(s.platformSettings.key, Object.values(KEYS)));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out = { updatedAt: null } as PricingSettings;
  for (const key of Object.keys(KEYS) as Key[]) {
    const row = byKey.get(KEYS[key]);
    (out as unknown as Record<Key, unknown>)[key] = parse(key, row?.value);
    if (row && (!out.updatedAt || row.updatedAt > out.updatedAt)) out.updatedAt = row.updatedAt;
  }
  return out;
}

export function feeSchedule(p: PricingSettings): FeeSchedule {
  return {
    standardPerTon: p.standardFeePerTon,
    subscriberPerTon: p.subscriberFeePerTon,
    foundingPerTon: p.foundingFeePerTon,
  };
}

export type PricingUpdate = Partial<Omit<PricingSettings, "updatedAt">>;

function serialize(key: Key, value: unknown): string {
  if (key === "transportSubscriptionMonthly") return value === null ? "" : toMoney(value as string);
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  return toMoney(value as string);
}

function checkMoney(key: Key, v: string): void {
  let d;
  try {
    d = dec(v);
  } catch {
    d = dec(NaN);
  }
  if (!d.isFinite() || d.lt(0) || d.gt(10_000) || !d.eq(d.toDecimalPlaces(2))) {
    throw new DomainError("INVALID_PRICE", "Prices must be between $0 and $10,000, in cents", {
      [key]: "Enter an amount between $0 and $10,000 (at most 2 decimals)",
    });
  }
}

function validate(u: PricingUpdate): void {
  for (const key of MONEY_KEYS) {
    const v = u[key];
    if (v !== undefined) checkMoney(key, v);
  }
  if (u.transportSubscriptionMonthly != null) {
    checkMoney("transportSubscriptionMonthly", u.transportSubscriptionMonthly);
  }
  if (
    u.foundingMonths !== undefined &&
    (!Number.isInteger(u.foundingMonths) || u.foundingMonths < 1 || u.foundingMonths > 24)
  ) {
    throw new DomainError("INVALID_MONTHS", "Founding period must be 1 to 24 months", {
      foundingMonths: "Enter 1 to 24 months",
    });
  }
}

/**
 * Saves the given pricing values. Fees apply to orders created from now on: each order stores the
 * fee (and how it was worked out) when it is created, so a change never alters what a buyer was shown.
 */
export async function setPricingSettings(
  db: Db,
  admin: { id: string },
  update: PricingUpdate,
): Promise<void> {
  validate(update);
  const entries = (Object.keys(KEYS) as Key[]).filter((k) => update[k] !== undefined);
  if (entries.length === 0) return;
  await db.transaction(async (tx) => {
    const before = await getPricingSettings(tx as unknown as Db);
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of entries) {
      const value = serialize(key, update[key]);
      await tx
        .insert(s.platformSettings)
        .values({ key: KEYS[key], value, updatedByUserId: admin.id })
        .onConflictDoUpdate({
          target: s.platformSettings.key,
          set: { value, updatedAt: new Date(), updatedByUserId: admin.id },
        });
      if (String(before[key]) !== String(parse(key, value))) {
        changes[key] = { from: before[key], to: parse(key, value) };
      }
    }
    if (Object.keys(changes).length > 0) {
      await recordAudit(tx, {
        actorUserId: admin.id,
        action: "settings.pricing_changed",
        entityType: "settings",
        entityId: null,
        metadata: changes,
      });
    }
  });
}

// ------------------------------------------------------------------ feature switches

/**
 * Parts of the platform an administrator can turn on or off from the Settings page. A missing row
 * means the default below.
 */
export interface FeatureSettings {
  /**
   * Sample kits: farmers create a kit, mail a sample in and get it tested. Off by default: the
   * client is not ready to pay for samples at launch. While off, farmers do not see the feature and
   * cannot create kits; administrators can still work through kits created earlier.
   */
  sampleKitsEnabled: boolean;
}

export const FEATURE_DEFAULTS: FeatureSettings = { sampleKitsEnabled: false };

const FEATURE_KEYS: Record<keyof FeatureSettings, string> = {
  sampleKitsEnabled: "feature_sample_kits",
};

export async function getFeatureSettings(db: Db): Promise<FeatureSettings> {
  const rows = await db
    .select()
    .from(s.platformSettings)
    .where(inArray(s.platformSettings.key, Object.values(FEATURE_KEYS)));
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const out = { ...FEATURE_DEFAULTS };
  for (const key of Object.keys(FEATURE_KEYS) as (keyof FeatureSettings)[]) {
    const raw = byKey.get(FEATURE_KEYS[key]);
    if (raw !== undefined) out[key] = raw === "true";
  }
  return out;
}

export async function sampleKitsEnabled(db: Db): Promise<boolean> {
  return (await getFeatureSettings(db)).sampleKitsEnabled;
}

export async function setFeatureSettings(
  db: Db,
  admin: { id: string },
  update: Partial<FeatureSettings>,
): Promise<void> {
  const entries = (Object.keys(FEATURE_KEYS) as (keyof FeatureSettings)[]).filter(
    (k) => typeof update[k] === "boolean",
  );
  if (entries.length === 0) return;
  await db.transaction(async (tx) => {
    const before = await getFeatureSettings(tx as unknown as Db);
    const changes: Record<string, { from: boolean; to: boolean }> = {};
    for (const key of entries) {
      const value = String(update[key]);
      await tx
        .insert(s.platformSettings)
        .values({ key: FEATURE_KEYS[key], value, updatedByUserId: admin.id })
        .onConflictDoUpdate({
          target: s.platformSettings.key,
          set: { value, updatedAt: new Date(), updatedByUserId: admin.id },
        });
      if (before[key] !== update[key]) changes[key] = { from: before[key], to: update[key]! };
    }
    if (Object.keys(changes).length > 0) {
      await recordAudit(tx, {
        actorUserId: admin.id,
        action: "settings.features_changed",
        entityType: "settings",
        entityId: null,
        metadata: changes,
      });
    }
  });
}
