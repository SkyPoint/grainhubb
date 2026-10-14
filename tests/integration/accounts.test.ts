import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { AuthFailure, authenticate, registerAccount } from "@/server/services/accounts";
import { changePassword, getOwnProfile, updateOwnProfile } from "@/server/services/profiles";
import { DomainError } from "@/server/errors";
import type { RegisterInput } from "@/features/auth/schemas";
import { db, pool } from "./helpers";

afterAll(() => pool.end());

let n = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++n}@Test.dev`;
const PASSWORD = "Passw0rd-long-enough";

const farmer = (e: string): RegisterInput => ({
  role: "FARMER",
  email: e,
  password: PASSWORD,
  confirmPassword: PASSWORD,
  fullName: "Jim Hartley",
  phone: "515-555-0142",
});

describe("registerAccount", () => {
  it("creates the user and exactly one matching profile", async () => {
    const e = email("farmer");
    const user = await registerAccount(db, farmer(e));
    expect(user.role).toBe("FARMER");
    expect(user.passwordHash).not.toContain(PASSWORD);
    const profile = await getOwnProfile(db, user.id, "FARMER");
    expect(profile.role === "FARMER" && profile.data.fullName).toBe("Jim Hartley");
  });

  it("stores the buyer phone (needed for transporter handoff later)", async () => {
    const user = await registerAccount(db, {
      role: "BUYER",
      email: email("buyer"),
      password: PASSWORD,
      confirmPassword: PASSWORD,
      fullName: "Maria",
      phone: "402-555-0178",
    });
    const profile = await getOwnProfile(db, user.id, "BUYER");
    expect(profile.role === "BUYER" && profile.data.phone).toBe("402-555-0178");
  });

  it("rejects a duplicate email regardless of case, with a field error", async () => {
    const e = email("dup");
    await registerAccount(db, farmer(e));
    await expect(registerAccount(db, farmer(e.toUpperCase()))).rejects.toMatchObject({
      code: "EMAIL_TAKEN",
      fieldErrors: { email: expect.any(String) },
    });
  });

  it("leaves no orphan user when the profile insert fails (atomic)", async () => {
    const e = email("atomic");
    const bad = { ...farmer(e), phone: null as unknown as string };
    await expect(registerAccount(db, bad)).rejects.toThrow();
    const rows = await db.select().from(s.users).where(eq(s.users.email, e.toLowerCase()));
    expect(rows).toHaveLength(0);
  });
});

describe("authenticate", () => {
  it("accepts valid credentials, case-insensitively, and records last login", async () => {
    const e = email("login");
    await registerAccount(db, farmer(e));
    const user = await authenticate(db, e.toUpperCase(), PASSWORD);
    expect(user.email).toBe(e.toLowerCase());
    const [row] = await db.select().from(s.users).where(eq(s.users.id, user.id));
    expect(row.lastLoginAt).not.toBeNull();
  });

  it("gives the same failure for wrong password and unknown email", async () => {
    const e = email("wrong");
    await registerAccount(db, farmer(e));
    await expect(authenticate(db, e, "nope")).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
    await expect(authenticate(db, "ghost@nowhere.dev", PASSWORD)).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
  });

  it("blocks suspended accounts even with the right password", async () => {
    const e = email("susp");
    const user = await registerAccount(db, farmer(e));
    await db.update(s.users).set({ status: "SUSPENDED" }).where(eq(s.users.id, user.id));
    await expect(authenticate(db, e, PASSWORD)).rejects.toBeInstanceOf(AuthFailure);
    await expect(authenticate(db, e, PASSWORD)).rejects.toMatchObject({ code: "SUSPENDED" });
  });
});

describe("profile updates", () => {
  it("updates only the caller's own profile and rejects a role mismatch", async () => {
    const user = await registerAccount(db, farmer(email("prof")));
    await updateOwnProfile(db, user.id, "FARMER", {
      role: "FARMER",
      fullName: "Jim H.",
      phone: "515-555-0000",
      city: "Ames",
    });
    const profile = await getOwnProfile(db, user.id, "FARMER");
    expect(profile.role === "FARMER" && profile.data.city).toBe("Ames");

    await expect(
      updateOwnProfile(db, user.id, "FARMER", {
        role: "BUYER",
        fullName: "x",
        phone: "5155550000",
      }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("changing the password bumps the session version and needs the current password", async () => {
    const e = email("pw");
    const user = await registerAccount(db, farmer(e));
    await expect(changePassword(db, user.id, "wrong", "NewPassw0rd-123")).rejects.toMatchObject({
      code: "INVALID_PASSWORD",
    });
    await changePassword(db, user.id, PASSWORD, "NewPassw0rd-123");
    const [row] = await db.select().from(s.users).where(eq(s.users.id, user.id));
    expect(row.sessionVersion).toBe(user.sessionVersion + 1);
    await expect(authenticate(db, e, PASSWORD)).rejects.toBeInstanceOf(AuthFailure);
    await expect(authenticate(db, e, "NewPassw0rd-123")).resolves.toBeDefined();
  });
});
