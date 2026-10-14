import { describe, expect, it } from "vitest";
import {
  farmerListQuerySchema,
  listingFormSchema,
  marketplaceQuerySchema,
} from "@/features/listings/schemas";

const valid = {
  commodityType: "Corn",
  gradeQuality: "No. 2",
  totalQuantity: 5000,
  askingPricePerBushel: 4.75,
  location: "Ames, IA",
  pickupAvailability: "Weekdays",
};

describe("listingFormSchema", () => {
  it("accepts a valid listing and drops empty notes", () => {
    const r = listingFormSchema.safeParse({ ...valid, notes: "  " });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.notes).toBeUndefined();
  });

  it("rejects non-positive and over-precise numbers", () => {
    expect(listingFormSchema.safeParse({ ...valid, totalQuantity: 0 }).success).toBe(false);
    expect(listingFormSchema.safeParse({ ...valid, totalQuantity: -5 }).success).toBe(false);
    expect(listingFormSchema.safeParse({ ...valid, totalQuantity: 1.2345 }).success).toBe(false);
    expect(listingFormSchema.safeParse({ ...valid, askingPricePerBushel: 0 }).success).toBe(false);
    expect(listingFormSchema.safeParse({ ...valid, askingPricePerBushel: 1.23456 }).success).toBe(
      false,
    );
  });

  it("requires every mandatory text field", () => {
    for (const key of [
      "commodityType",
      "gradeQuality",
      "location",
      "pickupAvailability",
    ] as const) {
      expect(listingFormSchema.safeParse({ ...valid, [key]: " " }).success).toBe(false);
    }
  });

  it("rejects strings where numbers are required (no silent coercion)", () => {
    expect(listingFormSchema.safeParse({ ...valid, totalQuantity: "5000" }).success).toBe(false);
  });
});

describe("marketplaceQuerySchema", () => {
  it("applies defaults for an empty query", () => {
    expect(marketplaceQuerySchema.parse({})).toMatchObject({
      sort: "newest",
      page: 1,
      pageSize: 12,
    });
  });

  it("parses filters and ignores garbage instead of throwing", () => {
    const q = marketplaceQuerySchema.parse({
      q: " corn ",
      minPrice: "3.5",
      maxPrice: "abc",
      page: "-4",
      sort: "hax",
      pageSize: "9999",
    });
    expect(q.q).toBe("corn");
    expect(q.minPrice).toBe(3.5);
    expect(q.maxPrice).toBeUndefined();
    expect(q.page).toBe(1);
    expect(q.sort).toBe("newest");
    expect(q.pageSize).toBe(12);
  });

  it("treats blank filter inputs as unset", () => {
    expect(marketplaceQuerySchema.parse({ q: "", minPrice: "" })).toMatchObject({
      q: undefined,
      minPrice: undefined,
    });
  });
});

describe("farmerListQuerySchema", () => {
  it("accepts only real statuses", () => {
    expect(farmerListQuerySchema.parse({ status: "ACTIVE" }).status).toBe("ACTIVE");
    expect(farmerListQuerySchema.parse({ status: "NOPE" }).status).toBeUndefined();
  });
});

describe("minimum purchase quantity", () => {
  const base = {
    commodityType: "Corn",
    gradeQuality: "No. 2",
    totalQuantity: 5000,
    askingPricePerBushel: 4.75,
    location: "Ames, IA",
    pickupAvailability: "Weekdays",
  };

  it("is optional and blank means no minimum", () => {
    expect(listingFormSchema.parse(base).minPurchaseQuantity).toBeUndefined();
    expect(
      listingFormSchema.parse({ ...base, minPurchaseQuantity: null }).minPurchaseQuantity,
    ).toBeUndefined();
  });

  it("accepts a positive minimum up to the listing size", () => {
    expect(
      listingFormSchema.parse({ ...base, minPurchaseQuantity: 1000 }).minPurchaseQuantity,
    ).toBe(1000);
    expect(listingFormSchema.safeParse({ ...base, minPurchaseQuantity: 5000 }).success).toBe(true);
  });

  it("rejects zero, negative, over-precise or larger-than-listing minimums", () => {
    for (const v of [0, -5, 1.2345, 5001]) {
      expect(listingFormSchema.safeParse({ ...base, minPurchaseQuantity: v }).success).toBe(false);
    }
  });
});
