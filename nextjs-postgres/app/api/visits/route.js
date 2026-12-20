import { cookies } from "next/headers";
import { ensureSchema, pool } from "../../../lib/db";
import { newVisitorId, sign, verify } from "../../../lib/session";

export const dynamic = "force-dynamic";

const COOKIE = "visitor";

export async function POST() {
  await ensureSchema();
  await pool().query("INSERT INTO visits DEFAULT VALUES");
  const { rows } = await pool().query("SELECT count(*)::int AS total FROM visits");
  const jar = await cookies();
  if (!verify(jar.get(COOKIE)?.value)) {
    jar.set(COOKIE, sign(newVisitorId()), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  }
  return Response.json({ total: rows[0].total });
}
