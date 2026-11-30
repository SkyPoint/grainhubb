import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import {
  createListing,
  getFarmerListings,
  getListingPhotos,
  getMarketplaceListing,
  searchMarketplace,
  updateListing,
  type PhotoVerifier,
} from "@/server/services/listings";
import { setAvatar } from "@/server/services/profiles";
import { marketplaceQuerySchema, type ListingFormInput } from "@/features/listings/schemas";
import { db, makeFarmer, pool } from "./helpers";

afterAll(() => pool.end());

let n = 0;
const input = (over: Partial<ListingFormInput> = {}): ListingFormInput => ({
  commodityType: `PhotoCorn-${Date.now()}-${++n}`,
  gradeQuality: "No. 2 Yellow",
  totalQuantity: 1000,
  askingPricePerBushel: 5,
  location: "Des Moines, IA",
  pickupAvailability: "Weekdays",
  ...over,
});
const url = (id: string) => `https://res.cloudinary.com/demo/image/upload/v1/${id}`;
/** Stands in for the Cloudinary signature check: only "signed" uploads pass. */
const verify: PhotoVerifier = (p) =>
  p.signature === "a".repeat(40) ? { publicId: p.publicId, url: url(p.publicId) } : null;
const fresh = (id: string) => ({ publicId: id, version: 1, signature: "a".repeat(40) });

describe("listing photos", () => {
  it("saves verified uploads in order and exposes the first as the cover", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input({ photos: [fresh("f/a"), fresh("f/b")] }), {
      requireApproval: false,
      verifyPhoto: verify,
    });
    const photos = await getListingPhotos(db, l.id);
    expect(photos.map((p) => [p.publicId, p.position])).toEqual([
      ["f/a", 0],
      ["f/b", 1],
    ]);
    const market = await getMarketplaceListing(db, l.id);
    expect(market?.coverPhotoUrl).toBe(url("f/a"));
    const search = await searchMarketplace(
      db,
      marketplaceQuerySchema.parse({ q: l.commodityType }),
    );
    expect(search.rows[0].coverPhotoUrl).toBe(url("f/a"));
    const mine = await getFarmerListings(db, profile.id, { page: 1, pageSize: 50 });
    expect(mine.rows.find((r) => r.id === l.id)?.coverPhotoUrl).toBe(url("f/a"));
  });

  it("refuses an unverified photo and creates nothing", async () => {
    const { profile } = await makeFarmer();
    const commodityType = `Forged-${Date.now()}`;
    await expect(
      createListing(
        db,
        profile.id,
        input({
          commodityType,
          photos: [{ publicId: "x/stolen", version: 1, signature: "b".repeat(40) }],
        }),
        { requireApproval: false, verifyPhoto: verify },
      ),
    ).rejects.toMatchObject({ code: "INVALID_UPLOAD" });
    const rows = await db
      .select()
      .from(s.listings)
      .where(eq(s.listings.commodityType, commodityType));
    expect(rows).toHaveLength(0);
  });

  it("reorders, keeps, adds and removes on edit, returning what to delete", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(
      db,
      profile.id,
      input({ photos: [fresh("e/a"), fresh("e/b"), fresh("e/c")] }),
      { requireApproval: false, verifyPhoto: verify },
    );
    const { removedPhotoIds } = await updateListing(
      db,
      profile.id,
      l.id,
      // keep c (now the cover) and a (saved photos need no signature), drop b, add d
      input({
        commodityType: l.commodityType,
        photos: [{ publicId: "e/c" }, fresh("e/d"), { publicId: "e/a" }],
      }),
      verify,
    );
    expect(removedPhotoIds).toEqual(["e/b"]);
    expect((await getListingPhotos(db, l.id)).map((p) => p.publicId)).toEqual([
      "e/c",
      "e/d",
      "e/a",
    ]);
    expect((await getMarketplaceListing(db, l.id))?.coverPhotoUrl).toBe(url("e/c"));
  });

  it("will not keep a 'saved' photo that belongs to another listing", async () => {
    const { profile } = await makeFarmer();
    const other = await createListing(db, profile.id, input({ photos: [fresh("o/a")] }), {
      requireApproval: false,
      verifyPhoto: verify,
    });
    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    await expect(
      updateListing(
        db,
        profile.id,
        l.id,
        input({ commodityType: l.commodityType, photos: [{ publicId: "o/a" }] }),
        verify,
      ),
    ).rejects.toMatchObject({ code: "INVALID_UPLOAD" });
    expect(await getListingPhotos(db, l.id)).toHaveLength(0);
    expect(await getListingPhotos(db, other.id)).toHaveLength(1);
  });

  it("leaves photos alone when the form does not send them", async () => {
    const { profile } = await makeFarmer();
    const l = await createListing(db, profile.id, input({ photos: [fresh("k/a")] }), {
      requireApproval: false,
      verifyPhoto: verify,
    });
    const { removedPhotoIds } = await updateListing(
      db,
      profile.id,
      l.id,
      input({ commodityType: l.commodityType }),
    );
    expect(removedPhotoIds).toEqual([]);
    expect(await getListingPhotos(db, l.id)).toHaveLength(1);
  });
});

describe("profile pictures", () => {
  it("sets, replaces and clears, reporting the replaced file; the seller's picture reaches buyers", async () => {
    const { user, profile } = await makeFarmer();
    expect(await setAvatar(db, user.id, { url: url("av/1"), publicId: "av/1" })).toBeNull();
    expect(await setAvatar(db, user.id, { url: url("av/2"), publicId: "av/2" })).toBe("av/1");

    const l = await createListing(db, profile.id, input(), { requireApproval: false });
    expect((await getMarketplaceListing(db, l.id))?.seller.avatarUrl).toBe(url("av/2"));

    expect(await setAvatar(db, user.id, null)).toBe("av/2");
    const [row] = await db.select().from(s.users).where(eq(s.users.id, user.id));
    expect([row.avatarUrl, row.avatarPublicId]).toEqual([null, null]);
  });
});
