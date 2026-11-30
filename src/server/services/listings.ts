import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { offersClosed } from "./events";
import { planListingCancellation } from "@/lib/domain/rules";
import { deriveListingStatus, isOpenForSale, type Inventory } from "@/lib/domain/inventory";
import { geocodePlace } from "../integrations/geocode";
import { isHay, unitFor } from "@/lib/domain/units";
import { dec, toQuantity, toUnitPrice } from "@/lib/money/decimal";
import type { ListingStatus, SellerType, SpecStatus } from "@/lib/constants/enums";
import type {
  FarmerListQuery,
  ListingFormInput,
  MarketplaceQuery,
} from "@/features/listings/schemas";
import type { ListingPhotoInput } from "@/features/media/schemas";

type Db = NodePgDatabase<Record<string, unknown>>;
export type ListingRow = typeof s.listings.$inferSelect;

export const toInventory = (row: ListingRow): Inventory => ({
  total: row.totalQuantity,
  available: row.availableQuantity,
  reserved: row.reservedQuantity,
  sold: row.soldQuantity,
});

const num = (v: number | undefined) => (v === undefined ? null : v.toFixed(2));

/** Spec-sheet and hay columns derived from the form. */
function detailColumns(input: ListingFormInput) {
  const hay = isHay(input.commodityType);
  return {
    quantityUnit: unitFor(input.commodityType),
    testWeight: hay ? null : num(input.testWeight),
    moisturePct: num(input.moisturePct),
    proteinPct: num(input.proteinPct),
    dockagePct: hay ? null : num(input.dockagePct),
    hayType: hay ? (input.hayType ?? null) : null,
    baleType: hay ? (input.baleType ?? null) : null,
    baleCount: hay ? (input.baleCount ?? null) : null,
  };
}

const hasSpecs = (d: ReturnType<typeof detailColumns>) =>
  [d.testWeight, d.moisturePct, d.proteinPct, d.dockagePct].some((v) => v !== null);

/**
 * The seller's own edits only ever produce NOT_VERIFIED or SELF_REPORTED. A tested / inspected
 * status survives only while the spec numbers are unchanged; changing them drops it back to
 * self-reported, since the confirmed numbers are no longer the ones shown.
 */
function nextSpecStatus(prev: ListingRow | null, d: ReturnType<typeof detailColumns>) {
  if (!hasSpecs(d))
    return {
      specStatus: "NOT_VERIFIED" as const,
      specVerifiedAt: null,
      specVerificationNote: null,
    };
  if (
    prev &&
    (prev.specStatus === "SAMPLE_TESTED" || prev.specStatus === "OFFICIALLY_INSPECTED") &&
    prev.testWeight === d.testWeight &&
    prev.moisturePct === d.moisturePct &&
    prev.proteinPct === d.proteinPct &&
    prev.dockagePct === d.dockagePct
  ) {
    return {};
  }
  return { specStatus: "SELF_REPORTED" as const, specVerifiedAt: null, specVerificationNote: null };
}

const notFound = () => new DomainError("NOT_FOUND", "Listing not found");

// ------------------------------------------------------------------ photos

export interface ListingPhoto {
  id: string;
  url: string;
  publicId: string;
  position: number;
}

/** Proves a NEW photo is the seller's own Cloudinary upload; null when it is not. */
export type PhotoVerifier = (photo: ListingPhotoInput) => { url: string; publicId: string } | null;

export async function getListingPhotos(db: Db, listingId: string): Promise<ListingPhoto[]> {
  return db
    .select({
      id: s.listingPhotos.id,
      url: s.listingPhotos.url,
      publicId: s.listingPhotos.publicId,
      position: s.listingPhotos.position,
    })
    .from(s.listingPhotos)
    .where(eq(s.listingPhotos.listingId, listingId))
    .orderBy(asc(s.listingPhotos.position), asc(s.listingPhotos.createdAt));
}

/**
 * The first photo of a listing (its cover), for list and card views. Written with explicit aliases:
 * a single-table select renders columns unqualified, which would bind `id` to the photo row.
 */
const coverPhotoUrl = sql<string | null>`(
  select lp.url from listing_photos lp
  where lp.listing_id = "listings"."id"
  order by lp.position asc, lp.created_at asc
  limit 1
)`;

/**
 * Makes the listing's photos exactly `inputs`, in that order (the first is the cover). A photo
 * already on THIS listing is kept as is; anything else must pass `verify` (a genuine upload in the
 * seller's own folder), so nobody can attach a URL or another account's picture. Returns the public
 * ids that were dropped, for the caller to delete from Cloudinary after the transaction commits.
 */
async function syncListingPhotos(
  tx: Db,
  listingId: string,
  inputs: ListingPhotoInput[],
  verify: PhotoVerifier,
): Promise<string[]> {
  const existing = await getListingPhotos(tx, listingId);
  const byId = new Map(existing.map((p) => [p.publicId, p]));
  const next = inputs.map((p) => {
    const kept = byId.get(p.publicId);
    if (kept) return { url: kept.url, publicId: kept.publicId };
    const verified = verify(p);
    if (!verified) {
      throw new DomainError("INVALID_UPLOAD", "A photo could not be verified. Upload it again.", {
        photos: "A photo could not be verified. Upload it again.",
      });
    }
    return verified;
  });
  await tx.delete(s.listingPhotos).where(eq(s.listingPhotos.listingId, listingId));
  if (next.length) {
    await tx
      .insert(s.listingPhotos)
      .values(next.map((p, position) => ({ listingId, position, ...p })));
  }
  const keep = new Set(next.map((p) => p.publicId));
  return existing.filter((p) => !keep.has(p.publicId)).map((p) => p.publicId);
}

const rejectAll: PhotoVerifier = () => null;

// ------------------------------------------------------------------ farmer commands

/** New listings go live immediately unless the platform requires admin approval first. */
export async function createListing(
  db: Db,
  farmerProfileId: string,
  input: ListingFormInput,
  opts: { requireApproval: boolean; verifyPhoto?: PhotoVerifier },
): Promise<ListingRow> {
  const qty = toQuantity(input.totalQuantity);
  const details = detailColumns(input);
  const point = await geocodePlace(input.location);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(s.listings)
      .values({
        ...details,
        lat: point ? String(point.lat) : null,
        lng: point ? String(point.lng) : null,
        ...nextSpecStatus(null, details),
        farmerProfileId,
        commodityType: input.commodityType,
        gradeQuality: input.gradeQuality,
        totalQuantity: qty,
        availableQuantity: qty,
        askingPricePerBushel: toUnitPrice(input.askingPricePerBushel),
        minPurchaseQuantity: input.minPurchaseQuantity
          ? toQuantity(input.minPurchaseQuantity)
          : null,
        location: input.location,
        pickupAvailability: input.pickupAvailability,
        notes: input.notes ?? null,
        status: opts.requireApproval ? "PENDING" : "ACTIVE",
      })
      .returning();
    if (input.photos?.length) {
      await syncListingPhotos(tx, row.id, input.photos, opts.verifyPhoto ?? rejectAll);
    }
    return row;
  });
}

/**
 * Once any quantity is reserved or sold, the commodity, grade and quantity are locked. The asking
 * price stays editable at any time: each existing order keeps the price it was made at (the price of
 * a purchase is locked by the order itself), so a change only affects future purchases.
 */
export async function updateListing(
  db: Db,
  farmerProfileId: string,
  listingId: string,
  input: ListingFormInput,
  verifyPhoto: PhotoVerifier = rejectAll,
): Promise<{ listing: ListingRow; removedPhotoIds: string[] }> {
  const point = await geocodePlace(input.location);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.listings)
      .where(and(eq(s.listings.id, listingId), eq(s.listings.farmerProfileId, farmerProfileId)))
      .for("update");
    if (!row) throw notFound();
    if (row.status === "CANCELLED" || row.status === "SOLD") {
      throw new DomainError("NOT_EDITABLE", "This listing can no longer be edited");
    }

    const hasActivity = dec(row.reservedQuantity).gt(0) || dec(row.soldQuantity).gt(0);
    const newQty = toQuantity(input.totalQuantity);
    const effectiveTotal = hasActivity ? row.totalQuantity : newQty;
    if (input.minPurchaseQuantity && dec(input.minPurchaseQuantity).gt(effectiveTotal)) {
      throw new DomainError(
        "INVALID_MINIMUM",
        "Minimum purchase cannot exceed the listing quantity",
        { "values.minPurchaseQuantity": "Cannot exceed the listing quantity" },
      );
    }

    if (hasActivity) {
      const locked: Record<string, string> = {};
      const msg = "Cannot be changed after quantity is reserved or sold";
      if (input.commodityType !== row.commodityType) locked.commodityType = msg;
      if (input.gradeQuality !== row.gradeQuality) locked.gradeQuality = msg;
      if (newQty !== row.totalQuantity) locked.totalQuantity = msg;
      if (Object.keys(locked).length) {
        throw new DomainError("LISTING_LOCKED", "Some fields are locked on this listing", locked);
      }
    }

    const details = detailColumns(input);
    const [updated] = await tx
      .update(s.listings)
      .set({
        ...details,
        ...nextSpecStatus(row, details),
        ...(point && { lat: String(point.lat), lng: String(point.lng) }),
        commodityType: input.commodityType,
        gradeQuality: input.gradeQuality,
        ...(hasActivity ? {} : { totalQuantity: newQty, availableQuantity: newQty }),
        askingPricePerBushel: toUnitPrice(input.askingPricePerBushel),
        minPurchaseQuantity: input.minPurchaseQuantity
          ? toQuantity(input.minPurchaseQuantity)
          : null,
        location: input.location,
        pickupAvailability: input.pickupAvailability,
        notes: input.notes ?? null,
      })
      .where(eq(s.listings.id, listingId))
      .returning();
    // Photos are only touched when the form sent them (it does whenever uploads are switched on).
    const removedPhotoIds = input.photos
      ? await syncListingPhotos(tx, listingId, input.photos, verifyPhoto)
      : [];
    return { listing: updated, removedPhotoIds };
  });
}

export type CancelKind = "FULL" | "REMAINDER";

/**
 * Cancels what the seller is allowed to cancel (client rule: only the UNPURCHASED portion).
 *  - nothing purchased or reserved: the whole listing is cancelled and its pending offers closed;
 *  - something purchased or reserved: only the available remainder is cancelled. The listing total
 *    shrinks to what is already in play and sales are closed, so reservations that later expire do
 *    not put bushels back on sale. Purchased quantities and their orders (and the freight bids on
 *    them) are untouched.
 */
export async function cancelListing(
  db: Db,
  farmerProfileId: string,
  listingId: string,
): Promise<{ listing: ListingRow; kind: CancelKind }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.listings)
      .where(and(eq(s.listings.id, listingId), eq(s.listings.farmerProfileId, farmerProfileId)))
      .for("update");
    if (!row) throw notFound();

    const plan = planListingCancellation({
      status: row.status,
      salesClosed: row.salesClosed,
      ...toInventory(row),
    });
    if (!plan.ok) throw new DomainError(plan.code, plan.message);

    const now = new Date();
    // Offers can never be fulfilled once the unpurchased portion is gone.
    const closedOffers = await tx
      .update(s.offers)
      .set({ status: "CANCELLED", respondedAt: now })
      .where(and(eq(s.offers.listingId, listingId), eq(s.offers.status, "PENDING")))
      .returning({ id: s.offers.id });
    await offersClosed(
      tx,
      listingId,
      closedOffers.map((o) => o.id),
    );

    if (plan.kind === "FULL") {
      const [updated] = await tx
        .update(s.listings)
        .set({ status: "CANCELLED" })
        .where(eq(s.listings.id, listingId))
        .returning();
      return { listing: updated, kind: "FULL" as const };
    }

    const inv = toInventory(row);
    const newTotal = toQuantity(dec(row.reservedQuantity).plus(row.soldQuantity));
    const closed: Inventory = { ...inv, total: newTotal, available: "0.000" };
    const [updated] = await tx
      .update(s.listings)
      .set({
        totalQuantity: newTotal,
        availableQuantity: "0.000",
        salesClosed: true,
        status: deriveListingStatus(row.status, closed, true),
        // keep the minimum valid against the smaller total
        minPurchaseQuantity:
          row.minPurchaseQuantity && dec(row.minPurchaseQuantity).gt(newTotal)
            ? newTotal
            : row.minPurchaseQuantity,
      })
      .where(eq(s.listings.id, listingId))
      .returning();
    return { listing: updated, kind: "REMAINDER" as const };
  });
}

// ------------------------------------------------------------------ farmer queries

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export async function getFarmerListings(
  db: Db,
  farmerProfileId: string,
  q: FarmerListQuery,
): Promise<Page<ListingRow & { coverPhotoUrl: string | null }>> {
  const where = and(
    eq(s.listings.farmerProfileId, farmerProfileId),
    q.status ? eq(s.listings.status, q.status) : undefined,
  );
  const [rows, [count]] = await Promise.all([
    db
      .select({ ...getTableColumns(s.listings), coverPhotoUrl })
      .from(s.listings)
      .where(where)
      .orderBy(desc(s.listings.createdAt), desc(s.listings.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.listings)
      .where(where),
  ]);
  return { rows, total: count.n, page: q.page, pageSize: q.pageSize };
}

export async function getFarmerListingCounts(
  db: Db,
  farmerProfileId: string,
): Promise<Record<ListingStatus, number>> {
  const rows = await db
    .select({ status: s.listings.status, n: sql<number>`count(*)::int` })
    .from(s.listings)
    .where(eq(s.listings.farmerProfileId, farmerProfileId))
    .groupBy(s.listings.status);
  const counts: Record<ListingStatus, number> = {
    PENDING: 0,
    ACTIVE: 0,
    PARTIALLY_SOLD: 0,
    SOLD: 0,
    CANCELLED: 0,
  };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

/** Ownership-scoped read: another farmer's listing looks identical to a missing one. */
export async function getFarmerListing(
  db: Db,
  farmerProfileId: string,
  listingId: string,
): Promise<ListingRow | null> {
  const [row] = await db
    .select()
    .from(s.listings)
    .where(and(eq(s.listings.id, listingId), eq(s.listings.farmerProfileId, farmerProfileId)));
  return row ?? null;
}

// ------------------------------------------------------------------ marketplace (buyer + transport)

const OPEN_STATUSES: ListingStatus[] = ["ACTIVE", "PARTIALLY_SOLD"];

export interface MarketplaceListing {
  id: string;
  farmerProfileId: string;
  commodityType: string;
  gradeQuality: string;
  totalQuantity: string;
  availableQuantity: string;
  askingPricePerBushel: string;
  location: string;
  pickupAvailability: string;
  notes: string | null;
  minPurchaseQuantity: string | null;
  status: ListingStatus;
  createdAt: Date;
  quantityUnit: "BUSHEL" | "TON";
  testWeight: string | null;
  moisturePct: string | null;
  proteinPct: string | null;
  dockagePct: string | null;
  specStatus: SpecStatus;
  specVerifiedAt: Date | null;
  specVerificationNote: string | null;
  hayType: string | null;
  baleType: string | null;
  baleCount: number | null;
  /** First listing photo (Cloudinary URL), or null when the seller added none. */
  coverPhotoUrl: string | null;
  /**
   * Seller details the farmer put on the platform. The client confirmed these are publicly visible
   * to signed-in users. The account email and password data are never included.
   */
  seller: {
    name: string;
    fullName: string;
    farmName: string | null;
    city: string | null;
    state: string | null;
    /** Non-farmer sellers (and farmers who opt in) appear as a plain "Seller". */
    sellerType: SellerType;
    listedAsSellerOnly: boolean;
    isOrganic: boolean;
    /** Seller's profile picture, or null. */
    avatarUrl: string | null;
  };
}

const marketplaceColumns = {
  id: s.listings.id,
  farmerProfileId: s.listings.farmerProfileId,
  commodityType: s.listings.commodityType,
  gradeQuality: s.listings.gradeQuality,
  totalQuantity: s.listings.totalQuantity,
  availableQuantity: s.listings.availableQuantity,
  askingPricePerBushel: s.listings.askingPricePerBushel,
  location: s.listings.location,
  pickupAvailability: s.listings.pickupAvailability,
  notes: s.listings.notes,
  minPurchaseQuantity: s.listings.minPurchaseQuantity,
  status: s.listings.status,
  createdAt: s.listings.createdAt,
  quantityUnit: s.listings.quantityUnit,
  testWeight: s.listings.testWeight,
  moisturePct: s.listings.moisturePct,
  proteinPct: s.listings.proteinPct,
  dockagePct: s.listings.dockagePct,
  specStatus: s.listings.specStatus,
  specVerifiedAt: s.listings.specVerifiedAt,
  specVerificationNote: s.listings.specVerificationNote,
  hayType: s.listings.hayType,
  baleType: s.listings.baleType,
  baleCount: s.listings.baleCount,
  coverPhotoUrl,
  avatarUrl: s.users.avatarUrl,
  sellerType: s.farmerProfiles.sellerType,
  listedAsSellerOnly: s.farmerProfiles.listedAsSellerOnly,
  isOrganic: s.farmerProfiles.isOrganic,
  farmName: s.farmerProfiles.farmName,
  fullName: s.farmerProfiles.fullName,
  city: s.farmerProfiles.city,
  state: s.farmerProfiles.state,
};

type MarketplaceRaw = Omit<MarketplaceListing, "seller"> & {
  farmName: string | null;
  fullName: string;
  city: string | null;
  state: string | null;
  sellerType: SellerType;
  listedAsSellerOnly: boolean;
  isOrganic: boolean;
  avatarUrl: string | null;
};

function toMarketplaceListing(r: MarketplaceRaw): MarketplaceListing {
  const {
    farmName,
    fullName,
    city,
    state,
    sellerType,
    listedAsSellerOnly,
    isOrganic,
    avatarUrl,
    ...rest
  } = r;
  return {
    ...rest,
    seller: {
      name: farmName || fullName,
      fullName,
      farmName,
      city,
      state,
      sellerType,
      listedAsSellerOnly,
      isOrganic,
      avatarUrl,
    },
  };
}

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);
const contains = (col: Parameters<typeof ilike>[0], v: string) => ilike(col, `%${escapeLike(v)}%`);

function marketplaceWhere(q: MarketplaceQuery): SQL | undefined {
  return and(
    inArray(s.listings.status, OPEN_STATUSES),
    gt(s.listings.availableQuantity, "0"),
    q.q
      ? or(
          contains(s.listings.commodityType, q.q),
          contains(s.listings.gradeQuality, q.q),
          contains(s.listings.location, q.q),
          contains(s.listings.notes, q.q),
        )
      : undefined,
    q.commodity ? contains(s.listings.commodityType, q.commodity) : undefined,
    q.grade ? contains(s.listings.gradeQuality, q.grade) : undefined,
    q.location ? contains(s.listings.location, q.location) : undefined,
    q.minPrice !== undefined ? gte(s.listings.askingPricePerBushel, String(q.minPrice)) : undefined,
    q.maxPrice !== undefined ? lte(s.listings.askingPricePerBushel, String(q.maxPrice)) : undefined,
    q.minQuantity !== undefined
      ? gte(s.listings.availableQuantity, String(q.minQuantity))
      : undefined,
  );
}

function marketplaceOrder(sort: MarketplaceQuery["sort"]) {
  switch (sort) {
    case "price_asc":
      return [asc(s.listings.askingPricePerBushel), desc(s.listings.id)];
    case "price_desc":
      return [desc(s.listings.askingPricePerBushel), desc(s.listings.id)];
    case "quantity_desc":
      return [desc(s.listings.availableQuantity), desc(s.listings.id)];
    default:
      return [desc(s.listings.createdAt), desc(s.listings.id)];
  }
}

/** Only purchasable inventory: cancelled, pending, sold-out and fully reserved listings never appear. */
export async function searchMarketplace(
  db: Db,
  q: MarketplaceQuery,
): Promise<Page<MarketplaceListing>> {
  const where = marketplaceWhere(q);
  const [rows, [count]] = await Promise.all([
    db
      .select(marketplaceColumns)
      .from(s.listings)
      .innerJoin(s.farmerProfiles, eq(s.listings.farmerProfileId, s.farmerProfiles.id))
      .innerJoin(s.users, eq(s.farmerProfiles.userId, s.users.id))
      .where(where)
      .orderBy(...marketplaceOrder(q.sort))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(s.listings)
      .where(where),
  ]);
  return {
    rows: rows.map(toMarketplaceListing),
    total: count.n,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Distinct commodity names currently for sale (powers the filter dropdown). */
export async function getOpenCommodities(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ commodityType: s.listings.commodityType })
    .from(s.listings)
    .where(and(inArray(s.listings.status, OPEN_STATUSES), gt(s.listings.availableQuantity, "0")))
    .orderBy(asc(s.listings.commodityType));
  return rows.map((r) => r.commodityType);
}

/** Public listing detail for buyers/transporters; null when it is not open for sale. */
export async function getMarketplaceListing(
  db: Db,
  listingId: string,
): Promise<MarketplaceListing | null> {
  const [row] = await db
    .select(marketplaceColumns)
    .from(s.listings)
    .innerJoin(s.farmerProfiles, eq(s.listings.farmerProfileId, s.farmerProfiles.id))
    .innerJoin(s.users, eq(s.farmerProfiles.userId, s.users.id))
    .where(eq(s.listings.id, listingId));
  if (!row) return null;
  const listing = toMarketplaceListing(row);
  const open = isOpenForSale(listing.status, {
    total: listing.totalQuantity,
    available: listing.availableQuantity,
    reserved: "0",
    sold: "0",
  });
  return open ? listing : null;
}
