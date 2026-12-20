import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

// Signs a small value (here a visitor id) with SESSION_SECRET, so a cookie cannot be forged.
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) {
    throw new Error("SESSION_SECRET must be set to at least 16 characters");
  }
  return value;
}

function mac(value) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function sign(value) {
  return `${value}.${mac(value)}`;
}

export function verify(token) {
  if (typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(mac(value));
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}

export function newVisitorId() {
  return randomUUID();
}
