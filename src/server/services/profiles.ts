import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { DomainError } from "../errors";
import { geocodePlace } from "../integrations/geocode";
import { hashPassword, verifyPassword } from "../auth/password";
import type { UserRole } from "@/lib/constants/enums";
import type { UpdateProfileInput } from "@/features/profiles/schemas";

type Db = NodePgDatabase<Record<string, unknown>>;

export type ProfileView =
  | { role: "FARMER"; data: typeof s.farmerProfiles.$inferSelect }
  | { role: "BUYER"; data: typeof s.buyerProfiles.$inferSelect }
  | { role: "TRANSPORT"; data: typeof s.transportCompanyProfiles.$inferSelect }
  | { role: "ADMIN"; data: null };

/** A user only ever reads their own profile (keyed by session user id, never a client-supplied id). */
export async function getOwnProfile(db: Db, userId: string, role: UserRole): Promise<ProfileView> {
  switch (role) {
    case "FARMER": {
      const [row] = await db
        .select()
        .from(s.farmerProfiles)
        .where(eq(s.farmerProfiles.userId, userId));
      return { role, data: row };
    }
    case "BUYER": {
      const [row] = await db
        .select()
        .from(s.buyerProfiles)
        .where(eq(s.buyerProfiles.userId, userId));
      return { role, data: row };
    }
    case "TRANSPORT": {
      const [row] = await db
        .select()
        .from(s.transportCompanyProfiles)
        .where(eq(s.transportCompanyProfiles.userId, userId));
      return { role, data: row };
    }
    default:
      return { role: "ADMIN", data: null };
  }
}

export async function updateOwnProfile(
  db: Db,
  userId: string,
  role: UserRole,
  input: UpdateProfileInput,
) {
  if (input.role !== role)
    throw new DomainError("FORBIDDEN", "Profile type does not match your account");

  switch (input.role) {
    case "FARMER":
      await db
        .update(s.farmerProfiles)
        .set({
          fullName: input.fullName,
          farmName: input.farmName ?? null,
          // Omitted fields stay as they are. Only non-farmers can hide the type.
          ...(input.sellerType && { sellerType: input.sellerType }),
          ...((input.sellerType || input.listedAsSellerOnly !== undefined) && {
            listedAsSellerOnly:
              input.sellerType === "FARMER" ? false : (input.listedAsSellerOnly ?? false),
          }),
          ...(input.isOrganic !== undefined && { isOrganic: input.isOrganic }),
          phone: input.phone,
          addressLine: input.addressLine ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
        })
        .where(eq(s.farmerProfiles.userId, userId));
      break;
    case "BUYER": {
      const point = await geocodePlace([input.city, input.state].filter(Boolean).join(", "));
      await db
        .update(s.buyerProfiles)
        .set({
          lat: point ? String(point.lat) : null,
          lng: point ? String(point.lng) : null,
          ...(input.showOnMap !== undefined && { showOnMap: input.showOnMap }),
          fullName: input.fullName,
          companyName: input.companyName ?? null,
          websiteUrl: input.websiteUrl ?? null,
          ...(input.isOrganic !== undefined && { isOrganic: input.isOrganic }),
          phone: input.phone,
          city: input.city ?? null,
          state: input.state ?? null,
        })
        .where(eq(s.buyerProfiles.userId, userId));
      break;
    }
    case "TRANSPORT":
      await db
        .update(s.transportCompanyProfiles)
        .set({
          companyName: input.companyName,
          contactName: input.contactName,
          phone: input.phone,
          dotNumber: input.dotNumber ?? null,
          mcNumber: input.mcNumber ?? null,
          city: input.city ?? null,
          state: input.state ?? null,
        })
        .where(eq(s.transportCompanyProfiles.userId, userId));
      break;
  }
}

/**
 * Sets (or with `null` clears) the profile picture and returns the public id of the picture it
 * replaced, so the caller can delete that file from Cloudinary once the change is committed.
 */
export async function setAvatar(
  db: Db,
  userId: string,
  avatar: { url: string; publicId: string } | null,
): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ old: s.users.avatarPublicId })
      .from(s.users)
      .where(eq(s.users.id, userId))
      .for("update");
    if (!row) throw new DomainError("NOT_FOUND", "Account not found");
    await tx
      .update(s.users)
      .set({ avatarUrl: avatar?.url ?? null, avatarPublicId: avatar?.publicId ?? null })
      .where(eq(s.users.id, userId));
    return row.old && row.old !== avatar?.publicId ? row.old : null;
  });
}

/** Changing the password bumps session_version so other sessions stop working. */
export async function changePassword(
  db: Db,
  userId: string,
  currentPassword: string,
  newPassword: string,
) {
  const [user] = await db.select().from(s.users).where(eq(s.users.id, userId));
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new DomainError("INVALID_PASSWORD", "Current password is incorrect", {
      currentPassword: "Current password is incorrect",
    });
  }
  await db
    .update(s.users)
    .set({ passwordHash: await hashPassword(newPassword), sessionVersion: user.sessionVersion + 1 })
    .where(eq(s.users.id, userId));
}

/** Resolves the caller's farmer profile id from their user id (never from client input). */
export async function getFarmerProfileId(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ id: s.farmerProfiles.id })
    .from(s.farmerProfiles)
    .where(eq(s.farmerProfiles.userId, userId));
  if (!row) throw new DomainError("NO_PROFILE", "Farmer profile not found");
  return row.id;
}

/** Resolves the caller's transport company profile id from their user id. */
export async function getTransportProfileId(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ id: s.transportCompanyProfiles.id })
    .from(s.transportCompanyProfiles)
    .where(eq(s.transportCompanyProfiles.userId, userId));
  if (!row) throw new DomainError("NO_PROFILE", "Transportation company profile not found");
  return row.id;
}

/** Resolves the caller's buyer profile id from their user id. */
export async function getBuyerProfileId(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ id: s.buyerProfiles.id })
    .from(s.buyerProfiles)
    .where(eq(s.buyerProfiles.userId, userId));
  if (!row) throw new DomainError("NO_PROFILE", "Buyer profile not found");
  return row.id;
}
