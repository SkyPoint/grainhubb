import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL,
});
async function main() {
  await migrate(drizzle(pool), { migrationsFolder: "./src/server/db/migrations" });
  await pool.end();
  console.log("migrations applied");
}
main();
