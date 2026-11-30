import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { accountStatus, sellerType, userRole } from "./enums";
import { createdAt, id, updatedAt } from "./_shared";

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull(),
    status: accountStatus("status").notNull().default("ACTIVE"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** Bump to invalidate existing sessions (suspension, password change). */
    sessionVersion: integer("session_version").notNull().default(1),
    /** Profile picture (Cloudinary delivery URL) and its public id, kept for deletion. */
    avatarUrl: text("avatar_url"),
    avatarPublicId: text("avatar_public_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`),
    index("users_role_status_idx").on(t.role, t.status),
  ],
);

export const farmerProfiles = pgTable("farmer_profiles", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  fullName: text("full_name").notNull(),
  farmName: text("farm_name"),
  /** FARMER, or a non-farmer seller (broker, grain company...). */
  sellerType: sellerType("seller_type").notNull().default("FARMER"),
  /** Non-farmers may be listed as a plain seller without being labelled a farmer. */
  listedAsSellerOnly: boolean("listed_as_seller_only").notNull().default(false),
  isOrganic: boolean("is_organic").notNull().default(false),
  phone: text("phone").notNull(),
  addressLine: text("address_line"),
  city: text("city"),
  state: text("state"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const buyerProfiles = pgTable("buyer_profiles", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  fullName: text("full_name").notNull(),
  companyName: text("company_name"),
  websiteUrl: text("website_url"),
  /** Appear on the public-ish map at city level. */
  showOnMap: boolean("show_on_map").notNull().default(true),
  lat: numeric("lat", { precision: 8, scale: 5 }),
  lng: numeric("lng", { precision: 8, scale: 5 }),
  isOrganic: boolean("is_organic").notNull().default(false),
  /** Set by an administrator after checking registration/licences; null = not verified. */
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  /** What was checked, shown beside the badge. */
  verificationScope: text("verification_scope"),
  /** Shared with a transport company only after the buyer selects that company's bid. */
  phone: text("phone").notNull(),
  city: text("city"),
  state: text("state"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const transportCompanyProfiles = pgTable("transport_company_profiles", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  companyName: text("company_name").notNull(),
  contactName: text("contact_name").notNull(),
  phone: text("phone").notNull(),
  dotNumber: text("dot_number"),
  mcNumber: text("mc_number"),
  city: text("city"),
  state: text("state"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
