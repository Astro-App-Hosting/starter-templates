import { pool } from "../../../lib/db";

export const dynamic = "force-dynamic";

// Liveness and readiness in one: 200 when the database answers, 503 when it does not.
export async function GET() {
  try {
    await pool().query("SELECT 1");
    return Response.json({ status: "ok", database: "ok" });
  } catch {
    return Response.json({ status: "unavailable", database: "unreachable" }, { status: 503 });
  }
}
