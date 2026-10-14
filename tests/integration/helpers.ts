import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@/server/db/schema";
import { TEST_DATABASE_URL } from "./global-setup";

export const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10 });
export const db = drizzle(pool, { schema });

let counter = 0;
const uniq = () => `${Date.now()}-${++counter}`;

export async function makeFarmer() {
  const [user] = await db
    .insert(schema.users)
    .values({ email: `farmer-${uniq()}@test.dev`, passwordHash: "x", role: "FARMER" })
    .returning();
  const [profile] = await db
    .insert(schema.farmerProfiles)
    .values({ userId: user.id, fullName: "Test Farmer", phone: "555-0100" })
    .returning();
  return { user, profile };
}

export async function makeBuyer() {
  const [user] = await db
    .insert(schema.users)
    .values({ email: `buyer-${uniq()}@test.dev`, passwordHash: "x", role: "BUYER" })
    .returning();
  const [profile] = await db
    .insert(schema.buyerProfiles)
    .values({ userId: user.id, fullName: "Test Buyer", phone: "555-0200" })
    .returning();
  return { user, profile };
}

export async function makeTransport() {
  const [user] = await db
    .insert(schema.users)
    .values({ email: `carrier-${uniq()}@test.dev`, passwordHash: "x", role: "TRANSPORT" })
    .returning();
  const [profile] = await db
    .insert(schema.transportCompanyProfiles)
    .values({
      userId: user.id,
      companyName: "Test Haulers",
      contactName: "Carl",
      phone: "555-0300",
    })
    .returning();
  return { user, profile };
}

export async function makeListing(farmerProfileId: string, total = "1000.000") {
  const [listing] = await db
    .insert(schema.listings)
    .values({
      farmerProfileId,
      commodityType: "Corn",
      gradeQuality: "No. 2 Yellow",
      totalQuantity: total,
      availableQuantity: total,
      askingPricePerBushel: "5.0000",
      location: "Des Moines, IA",
      pickupAvailability: "Weekdays",
      status: "ACTIVE",
    })
    .returning();
  return listing;
}
