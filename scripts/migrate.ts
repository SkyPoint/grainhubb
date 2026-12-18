import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { withExplicitSslMode } from "../src/server/db/connection-string";

const pool = new Pool({
  connectionString: withExplicitSslMode(
    process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL,
  ),
});
async function main() {
  await migrate(drizzle(pool), { migrationsFolder: "./src/server/db/migrations" });
  await pool.end();
  console.log("migrations applied");
}
main();
