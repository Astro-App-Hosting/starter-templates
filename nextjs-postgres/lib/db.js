import pg from "pg";
import { positiveInt } from "./env.mjs";

// One pool per server process. DATABASE_URL is set when the database is attached to the app.
const globalForPool = globalThis;

export function pool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!globalForPool.__pgPool) {
    globalForPool.__pgPool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: positiveInt("DATABASE_POOL_SIZE", 5),
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });
  }
  return globalForPool.__pgPool;
}

let ready;

// Creates the table the example uses, once per process. Real apps keep their schema in migrations.
export function ensureSchema() {
  ready ??= pool()
    .query(
      `CREATE TABLE IF NOT EXISTS visits (
         id bigserial PRIMARY KEY,
         visited_at timestamptz NOT NULL DEFAULT now()
       )`,
    )
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  return ready;
}
