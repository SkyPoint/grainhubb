import "dotenv/config";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, sql } from "drizzle-orm";
import * as s from "../src/server/db/schema";
import { hashPassword } from "../src/server/auth/password";
import { withExplicitSslMode } from "../src/server/db/connection-string";

/**
 * Local/demo seed. Safe to re-run (upserts by email). Refuses to run in production unless
 * SEED_ALLOW_PRODUCTION=1 (only the admin account is then created).
 */
const isProd = process.env.NODE_ENV === "production";
if (isProd && process.env.SEED_ALLOW_PRODUCTION !== "1") {
  console.error(
    "Refusing to seed in production (set SEED_ALLOW_PRODUCTION=1 for admin-only seed).",
  );
  process.exit(1);
}

const pool = new Pool({ connectionString: withExplicitSslMode(process.env.DATABASE_URL) });
const db = drizzle(pool);

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "GrainHubb!2026";
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@grainhubb.local";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? DEMO_PASSWORD;

// The demo password is public (it is in this repository). A production admin must never use it.
if (isProd && (!process.env.SEED_ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD.length < 12)) {
  console.error(
    "Production seed requires SEED_ADMIN_PASSWORD (12+ characters, not the demo password).",
  );
  process.exit(1);
}

async function upsertUser(
  email: string,
  role: (typeof s.users.$inferInsert)["role"],
  password: string,
) {
  const existing = await db
    .select()
    .from(s.users)
    .where(eq(sql`lower(${s.users.email})`, email.toLowerCase()));
  if (existing[0]) return existing[0];
  const [user] = await db
    .insert(s.users)
    .values({
      email,
      role,
      passwordHash: await hashPassword(password),
      emailVerifiedAt: new Date(),
    })
    .returning();
  return user;
}

async function main() {
  const admin = await upsertUser(ADMIN_EMAIL, "ADMIN", ADMIN_PASSWORD);
  console.log(`admin       ${admin.email}`);
  if (isProd) return;

  const farmerUser = await upsertUser("farmer@grainhubb.local", "FARMER", DEMO_PASSWORD);
  const buyerUser = await upsertUser("buyer@grainhubb.local", "BUYER", DEMO_PASSWORD);
  const carrierUser = await upsertUser("transport@grainhubb.local", "TRANSPORT", DEMO_PASSWORD);

  await db
    .insert(s.farmerProfiles)
    .values({
      userId: farmerUser.id,
      fullName: "Jim Hartley",
      farmName: "Hartley Family Farms",
      phone: "515-555-0142",
      city: "Ames",
      state: "IA",
    })
    .onConflictDoNothing();
  await db
    .insert(s.buyerProfiles)
    .values({
      userId: buyerUser.id,
      fullName: "Maria Lopez",
      companyName: "Lopez Feed & Grain",
      phone: "402-555-0178",
      city: "Omaha",
      state: "NE",
    })
    .onConflictDoNothing();
  await db
    .insert(s.transportCompanyProfiles)
    .values({
      userId: carrierUser.id,
      companyName: "Prairie Haulers LLC",
      contactName: "Dale Peters",
      phone: "319-555-0199",
      dotNumber: "1234567",
      mcNumber: "MC-765432",
      city: "Cedar Rapids",
      state: "IA",
    })
    .onConflictDoNothing();

  const [farmer] = await db
    .select()
    .from(s.farmerProfiles)
    .where(eq(s.farmerProfiles.userId, farmerUser.id));
  const existing = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.listings)
    .where(eq(s.listings.farmerProfileId, farmer.id));
  if (existing[0].n === 0) {
    const demo = [
      {
        commodityType: "Corn",
        gradeQuality: "No. 2 Yellow",
        qty: "25000.000",
        price: "4.7500",
        location: "Ames, IA",
        pickup: "Weekdays 7am-5pm",
        status: "ACTIVE" as const,
      },
      {
        commodityType: "Soybeans",
        gradeQuality: "No. 1",
        qty: "12000.000",
        price: "11.2000",
        location: "Story City, IA",
        pickup: "By appointment",
        status: "ACTIVE" as const,
      },
      {
        commodityType: "Wheat",
        gradeQuality: "Hard Red Winter",
        qty: "8000.000",
        price: "6.1000",
        location: "Nevada, IA",
        pickup: "Weekends",
        status: "PENDING" as const,
      },
    ];
    await db.insert(s.listings).values(
      demo.map((d) => ({
        farmerProfileId: farmer.id,
        commodityType: d.commodityType,
        gradeQuality: d.gradeQuality,
        totalQuantity: d.qty,
        availableQuantity: d.qty,
        askingPricePerBushel: d.price,
        location: d.location,
        pickupAvailability: d.pickup,
        status: d.status,
      })),
    );
  }

  console.log(
    `demo users  farmer@ / buyer@ / transport@grainhubb.local  (password: ${DEMO_PASSWORD})`,
  );
}

main()
  .then(() => pool.end())
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });
