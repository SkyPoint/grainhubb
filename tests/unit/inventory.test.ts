import { describe, expect, it } from "vitest";
import {
  assertInventoryValid,
  commit,
  deriveListingStatus,
  InventoryError,
  isOpenForSale,
  release,
  releaseClosed,
  reserve,
  type Inventory,
} from "@/lib/domain/inventory";

const q = (v: string) => Number(v).toFixed(3);
const inv = (available: string, reserved = "0", sold = "0"): Inventory => ({
  total: (Number(available) + Number(reserved) + Number(sold)).toFixed(3),
  available: q(available),
  reserved: q(reserved),
  sold: q(sold),
});

describe("inventory transitions", () => {
  it("reserve moves available to reserved and keeps the invariant", () => {
    const next = reserve(inv("1000.000"), "250.500");
    expect(next).toMatchObject({ available: "749.500", reserved: "250.500", sold: "0.000" });
    expect(() => assertInventoryValid(next)).not.toThrow();
  });

  it("reserve rejects more than available without changing anything", () => {
    const start = inv("100.000");
    expect(() => reserve(start, "100.001")).toThrowError(InventoryError);
    expect(start.available).toBe("100.000");
  });

  it("reserve rejects zero and negative quantities", () => {
    expect(() => reserve(inv("10.000"), "0")).toThrowError(/greater than zero/);
    expect(() => reserve(inv("10.000"), "-5")).toThrowError(/greater than zero/);
  });

  it("allows reserving exactly the remaining stock (last bushels)", () => {
    expect(reserve(inv("40.000"), "40")).toMatchObject({ available: "0.000", reserved: "40.000" });
  });

  it("commit moves reserved to sold", () => {
    const next = commit(inv("500.000", "300.000"), "300");
    expect(next).toMatchObject({ available: "500.000", reserved: "0.000", sold: "300.000" });
    expect(() => assertInventoryValid(next)).not.toThrow();
  });

  it("commit and release cannot exceed the reserved quantity", () => {
    expect(() => commit(inv("10.000", "5.000"), "6")).toThrowError(InventoryError);
    expect(() => release(inv("10.000", "5.000"), "6")).toThrowError(InventoryError);
  });

  it("release returns reserved stock to available", () => {
    expect(release(inv("10.000", "5.000"), "5")).toMatchObject({
      available: "15.000",
      reserved: "0.000",
    });
  });

  it("uses exact decimal math (no float drift)", () => {
    const next = reserve(inv("0.300"), "0.100");
    expect(next.available).toBe("0.200");
  });

  it("assertInventoryValid detects an unbalanced listing", () => {
    expect(() =>
      assertInventoryValid({
        total: "100.000",
        available: "50.000",
        reserved: "0.000",
        sold: "40.000",
      }),
    ).toThrowError(/Total/);
  });
});

describe("listing status derivation", () => {
  it("stays ACTIVE with no sales", () => {
    expect(deriveListingStatus("ACTIVE", inv("100.000", "20.000"))).toBe("ACTIVE");
  });
  it("becomes PARTIALLY_SOLD once something is sold and stock remains", () => {
    expect(deriveListingStatus("ACTIVE", inv("50.000", "0", "50.000"))).toBe("PARTIALLY_SOLD");
  });
  it("becomes SOLD only when nothing is available or reserved", () => {
    expect(deriveListingStatus("PARTIALLY_SOLD", inv("0", "0", "100.000"))).toBe("SOLD");
    expect(deriveListingStatus("PARTIALLY_SOLD", inv("0", "10.000", "90.000"))).toBe(
      "PARTIALLY_SOLD",
    );
  });
  it("never revives a cancelled or pending listing", () => {
    expect(deriveListingStatus("CANCELLED", inv("100.000"))).toBe("CANCELLED");
    expect(deriveListingStatus("PENDING", inv("100.000"))).toBe("PENDING");
  });
  it("only ACTIVE / PARTIALLY_SOLD with stock is open for sale", () => {
    expect(isOpenForSale("ACTIVE", inv("1.000"))).toBe(true);
    expect(isOpenForSale("ACTIVE", inv("0", "1.000"))).toBe(false);
    expect(isOpenForSale("SOLD", inv("0", "0", "5.000"))).toBe(false);
    expect(isOpenForSale("CANCELLED", inv("5.000"))).toBe(false);
  });
});

describe("listing with its unpurchased portion cancelled (sales closed)", () => {
  it("releaseClosed shrinks the total instead of putting bushels back on sale", () => {
    const start: Inventory = {
      total: "100.000",
      available: "0.000",
      reserved: "40.000",
      sold: "60.000",
    };
    const next = releaseClosed(start, "40");
    expect(next).toEqual({
      total: "60.000",
      available: "0.000",
      reserved: "0.000",
      sold: "60.000",
    });
    expect(() => assertInventoryValid(next)).not.toThrow();
  });

  it("releaseClosed cannot release more than is reserved", () => {
    expect(() => releaseClosed(inv("0", "5", "10"), "6")).toThrowError(InventoryError);
  });

  it("closed listings finish as SOLD (something sold) or CANCELLED (nothing sold)", () => {
    expect(deriveListingStatus("PARTIALLY_SOLD", inv("0", "0", "60"), true)).toBe("SOLD");
    expect(deriveListingStatus("ACTIVE", inv("0", "0", "0"), true)).toBe("CANCELLED");
    // still waiting on a reservation: not final yet
    expect(deriveListingStatus("PARTIALLY_SOLD", inv("0", "20", "60"), true)).toBe(
      "PARTIALLY_SOLD",
    );
  });
});
