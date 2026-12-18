import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { getEnv } from "@/env";
import { withExplicitSslMode } from "./connection-string";

const globalForDb = globalThis as unknown as { __pgPool?: Pool };

function createPool(): Pool {
  const env = getEnv();
  return new Pool({
    connectionString: withExplicitSslMode(env.DATABASE_URL),
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

/** Single shared pool (survives dev hot-reload). Keep DB_POOL_MAX small on cPanel. */
export const pool = globalForDb.__pgPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.__pgPool = pool;

export const db = drizzle(pool);
export type Db = typeof db;
