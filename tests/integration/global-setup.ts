import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://grainhubb:grainhubb@localhost:5440/grainhubb_test";

/** Rebuilds the test schema from the committed migrations before integration tests run. */
export default async function setup() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
  try {
    await pool.query(
      "drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;",
    );
    await migrate(drizzle(pool), {
      migrationsFolder: path.resolve(__dirname, "../../src/server/db/migrations"),
    });
  } finally {
    await pool.end();
  }
}
