import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { accountStatus, userRole } from "./enums";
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
