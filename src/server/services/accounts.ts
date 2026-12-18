import { eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "../auth/password";
import { recordAudit } from "./audit";
import { DomainError } from "../errors";
import type { RegisterInput } from "@/features/auth/schemas";
import { enrollFoundingMemberOnSignup } from "./memberships";
import { getPricingSettings } from "./settings";

type Db = NodePgDatabase<Record<string, unknown>>;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Hash used to keep login timing constant when the email does not exist. */
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");

export type AuthFailureCode = "INVALID_CREDENTIALS" | "SUSPENDED" | "PENDING";

export class AuthFailure extends Error {
  constructor(public readonly code: AuthFailureCode) {
    super(code);
    this.name = "AuthFailure";
  }
}

/** Verifies the password (step 1 of sign-in). Always spends a hash computation to avoid revealing whether an email exists. */
export async function authenticate(db: Db, email: string, password: string) {
  const [user] = await db
    .select()
    .from(s.users)
    .where(eq(sql`lower(${s.users.email})`, normalizeEmail(email)))
    .limit(1);

  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) throw new AuthFailure("INVALID_CREDENTIALS");
  if (user.status === "SUSPENDED") throw new AuthFailure("SUSPENDED");
  if (user.status === "PENDING") throw new AuthFailure("PENDING");

  // lastLoginAt is stamped once the emailed code is verified (see two-factor.ts).
  return user;
}

/** Creates the user and exactly one role profile atomically. Admins can never self-register. */
export async function registerAccount(db: Db, input: RegisterInput) {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  const pricing = await getPricingSettings(db);

  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(s.users)
        .values({ email, passwordHash, role: input.role })
        .returning();

      switch (input.role) {
        case "FARMER":
          await tx.insert(s.farmerProfiles).values({
            userId: user.id,
            fullName: input.fullName,
            farmName: input.farmName || null,
            phone: input.phone,
            city: input.city || null,
            state: input.state || null,
          });
          break;
        case "BUYER":
          await tx.insert(s.buyerProfiles).values({
            userId: user.id,
            fullName: input.fullName,
            companyName: input.companyName || null,
            phone: input.phone,
            city: input.city || null,
            state: input.state || null,
          });
          break;
        case "TRANSPORT":
          await tx.insert(s.transportCompanyProfiles).values({
            userId: user.id,
            companyName: input.companyName,
            contactName: input.contactName,
            phone: input.phone,
            dotNumber: input.dotNumber || null,
            mcNumber: input.mcNumber || null,
            city: input.city || null,
            state: input.state || null,
          });
          break;
      }
      await enrollFoundingMemberOnSignup(tx, user, pricing);
      return user;
    });
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string }).cause?.code;
    if (code === "23505") {
      throw new DomainError("EMAIL_TAKEN", "An account with this email already exists", {
        email: "This email is already registered",
      });
    }
    throw err;
  }
}

/**
 * Admin: adds another platform administrator (a team member). Returns a one-time temporary password
 * for the admin to hand over; the new admin can change it with "Forgot password". The email is
 * marked verified because an admin vouches for it.
 */
export async function createAdminAccount(
  db: Db,
  actor: { id: string },
  emailInput: string,
): Promise<{ id: string; email: string; temporaryPassword: string }> {
  const email = normalizeEmail(emailInput);
  const temporaryPassword = `${randomBytes(12).toString("base64url")}#9`;
  const passwordHash = await hashPassword(temporaryPassword);
  try {
    const user = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(s.users)
        .values({ email, passwordHash, role: "ADMIN", emailVerifiedAt: new Date() })
        .returning();
      await recordAudit(tx, {
        actorUserId: actor.id,
        action: "admin.admin_added",
        entityType: "user",
        entityId: u.id,
        metadata: { email },
      });
      return u;
    });
    return { id: user.id, email: user.email, temporaryPassword };
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") {
      throw new DomainError("EMAIL_TAKEN", "An account with this email already exists", {
        email: "This email is already registered",
      });
    }
    throw err;
  }
}
