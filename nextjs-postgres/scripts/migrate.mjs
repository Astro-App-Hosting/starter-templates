// Creates the example table ahead of the first request: `npm run migrate` (DATABASE_URL must be set).
import pg from "pg";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(
  "CREATE TABLE IF NOT EXISTS visits (id bigserial PRIMARY KEY, visited_at timestamptz NOT NULL DEFAULT now())",
);
await client.end();
console.log("Schema is up to date.");
