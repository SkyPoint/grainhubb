import { describe, expect, it } from "vitest";
import { plural, priceLabel, thumbKind } from "@/features/marketing/format";

describe("marketing format helpers", () => {
  it("maps free-text commodities to a thumbnail", () => {
    expect(thumbKind("Corn")).toBe("corn");
    expect(thumbKind("Yellow CORN")).toBe("corn");
    expect(thumbKind("Soybeans")).toBe("soy");
    expect(thumbKind("Hard Red Winter Wheat")).toBe("wheat");
    expect(thumbKind("Sunflowers")).toBe("grain");
  });

  it("formats asking prices", () => {
    expect(priceLabel("4.7500")).toBe("$4.75");
    expect(priceLabel("11.2")).toBe("$11.20");
    expect(priceLabel("4.125")).toBe("$4.125");
  });

  it("pluralises counts", () => {
    expect(plural(1, "listing")).toBe("1 listing");
    expect(plural(0, "listing")).toBe("0 listings");
    expect(plural(1200, "trucking company", "trucking companies")).toBe("1,200 trucking companies");
  });
});
