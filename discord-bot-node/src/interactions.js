// The interactions endpoint: Discord sends each slash command to <WEBHOOK_URL>/interactions as an HTTP POST, signed
// with the application's key. Every request's signature is checked with Node's own crypto (Ed25519 over the
// timestamp header followed by the raw body); a request without a valid one is refused with 401, which Discord also
// checks when the endpoint is saved in the Developer Portal. Nothing here writes a request's body or the token.
import { createPublicKey, verify } from "node:crypto";
import http from "node:http";
import { InteractionResponseType, InteractionType, MessageFlags } from "discord.js";
import { answer } from "./bot.js";

export const INTERACTIONS_PATH = "/interactions";
export const SIGNATURE_HEADER = "x-signature-ed25519";
export const TIMESTAMP_HEADER = "x-signature-timestamp";
// An interaction is a few kilobytes; anything far larger is refused at once: 413, then the connection is closed
export const MAX_BODY_BYTES = 256 * 1024;
// A signed request is answered only while its X-Signature-Timestamp (Unix seconds) is within this many seconds of
// the server's clock, so a recorded request cannot be sent again later. Discord's docs ask for the signature check
// and do not name a window: five minutes is this template's choice (verify)
export const MAX_CLOCK_SKEW_SECONDS = 300;
export const UNKNOWN_COMMAND = "This bot does not know that command.";

// The DER prefix of an Ed25519 public key (SubjectPublicKeyInfo, RFC 8410): Discord gives the raw 32 bytes as hex
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function publicKeyFrom(hex) {
  const raw = Buffer.from(String(hex), "hex");
  if (raw.length !== 32) throw new Error("An Ed25519 public key is 32 bytes (64 hexadecimal characters)");
  return createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

// true only for a request signed with the application's key
export function isSigned(key, signature, timestamp, body) {
  if (typeof signature !== "string" || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  if (typeof timestamp !== "string" || !timestamp) return false;
  try {
    return verify(null, Buffer.concat([Buffer.from(timestamp, "utf8"), body]), key, Buffer.from(signature, "hex"));
  } catch {
    return false;
  }
}

// true only for a timestamp within MAX_CLOCK_SKEW_SECONDS of now (either way)
export function isFresh(timestamp, now = Date.now()) {
  if (typeof timestamp !== "string" || !/^\d{1,12}$/.test(timestamp)) return false;
  return Math.abs(now / 1000 - Number(timestamp)) <= MAX_CLOCK_SKEW_SECONDS;
}

// The answer to one interaction, or null for a kind this bot does not handle
export function respond(interaction) {
  if (interaction?.type === InteractionType.Ping) return { type: InteractionResponseType.Pong };
  if (interaction?.type === InteractionType.ApplicationCommand) {
    const user = interaction.member?.user ?? interaction.user; // in a server, or in a direct message
    const text = answer(interaction.data?.name, user?.username ?? "there");
    return {
      type: InteractionResponseType.ChannelMessageWithSource,
      data: text ? { content: text } : { content: UNKNOWN_COMMAND, flags: MessageFlags.Ephemeral },
    };
  }
  return null;
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

// 413 and the connection closed once the answer is out: nothing more of the request is read
function tooLarge(req, res) {
  const text = JSON.stringify({ error: "request too large" });
  res.writeHead(413, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), Connection: "close" });
  res.end(text, () => req.destroy());
}

// ``beat`` is the heartbeat (heartbeat.js): each interaction answered, PING included, is one
export function createInteractionsServer(publicKey, beat = () => false) {
  const key = typeof publicKey === "string" ? publicKeyFrom(publicKey) : publicKey;
  return http.createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== INTERACTIONS_PATH) return send(res, 404, { error: "not found" });
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return send(res, 405, { error: "method not allowed" });
    }
    if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) return tooLarge(req, res);
    const chunks = [];
    let size = 0;
    let refused = false;
    req.on("data", (chunk) => {
      if (refused) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        refused = true;
        chunks.length = 0;
        return tooLarge(req, res);
      }
      chunks.push(chunk);
    });
    req.on("error", () => res.destroy());
    req.on("end", () => {
      if (refused) return;
      const body = Buffer.concat(chunks);
      const timestamp = req.headers[TIMESTAMP_HEADER];
      if (!isSigned(key, req.headers[SIGNATURE_HEADER], timestamp, body)) {
        return send(res, 401, { error: "invalid request signature" });
      }
      if (!isFresh(timestamp)) return send(res, 401, { error: "request timestamp too old or too new" });
      let interaction;
      try {
        interaction = JSON.parse(body.toString("utf8"));
      } catch {
        return send(res, 400, { error: "not JSON" });
      }
      const reply = respond(interaction);
      if (!reply) return send(res, 400, { error: "not handled by this bot" });
      send(res, 200, reply);
      beat("interaction");
      return undefined;
    });
  });
}
