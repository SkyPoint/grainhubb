import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema } from "@/features/auth/schemas";

const base = { email: "a@b.co", password: "Passw0rdPassw0rd", confirmPassword: "Passw0rdPassw0rd" };

describe("registerSchema", () => {
  it("accepts a farmer and normalizes empty optionals", () => {
    const r = registerSchema.safeParse({
      ...base,
      role: "FARMER",
      fullName: "Jim",
      phone: "515-555-0142",
      farmName: "",
    });
    expect(r.success).toBe(true);
    if (r.success) expect((r.data as { farmName?: string }).farmName).toBeUndefined();
  });

  it("never allows self-registering an administrator", () => {
    const r = registerSchema.safeParse({
      ...base,
      role: "ADMIN",
      fullName: "x",
      phone: "5155550142",
    });
    expect(r.success).toBe(false);
  });

  it("requires matching, sufficiently strong passwords", () => {
    const mismatch = registerSchema.safeParse({
      ...base,
      confirmPassword: "different1234",
      role: "BUYER",
      fullName: "M",
      phone: "4025550178",
    });
    expect(mismatch.success).toBe(false);

    const weak = registerSchema.safeParse({
      ...base,
      password: "short1",
      confirmPassword: "short1",
      role: "BUYER",
      fullName: "M",
      phone: "4025550178",
    });
    expect(weak.success).toBe(false);

    const noDigit = registerSchema.safeParse({
      ...base,
      password: "onlyletterslong",
      confirmPassword: "onlyletterslong",
      role: "BUYER",
      fullName: "M",
      phone: "4025550178",
    });
    expect(noDigit.success).toBe(false);
  });

  it("requires buyer phone and transport company fields", () => {
    expect(
      registerSchema.safeParse({ ...base, role: "BUYER", fullName: "M", phone: "" }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ ...base, role: "TRANSPORT", phone: "3195550199" }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        ...base,
        role: "TRANSPORT",
        companyName: "Prairie Haulers",
        contactName: "Dale",
        phone: "3195550199",
      }).success,
    ).toBe(true);
  });

  it("rejects invalid email addresses", () => {
    expect(
      registerSchema.safeParse({
        ...base,
        email: "not-an-email",
        role: "BUYER",
        fullName: "M",
        phone: "4025550178",
      }).success,
    ).toBe(false);
  });
});

describe("loginSchema", () => {
  it("trims email and requires a password", () => {
    expect(loginSchema.safeParse({ email: "  a@b.co ", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});
