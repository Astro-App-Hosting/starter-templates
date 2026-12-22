// The interactions endpoint without Discord: its settings, the signature check with a key pair made for the test,
// PING and the commands, refused requests, and how it starts (the application read, the commands, the port).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import http from "node:http";
import { test } from "node:test";
import { InteractionResponseType, InteractionType, MessageFlags, Routes } from "discord.js";
import { main, PUBLIC_KEY_UNREADABLE, runInteractions, TOKEN_REJECTED } from "./app.js";
import { COMMANDS } from "./bot.js";
import {
  createInteractionsServer,
  INTERACTIONS_PATH,
  isFresh,
  isSigned,
  MAX_BODY_BYTES,
  MAX_CLOCK_SKEW_SECONDS,
  publicKeyFrom,
  respond,
  UNKNOWN_COMMAND,
} from "./interactions.js";
import { loadSettings } from "./settings.js";

const TOKEN = "test.token.not-real";
const URL_BASE = "https://bot.example.test";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
// the raw 32 bytes as hex, as the Developer Portal shows a Public Key
const PUBLIC_HEX = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const other = generateKeyPairSync("ed25519");

const now = () => String(Math.floor(Date.now() / 1000));

function signed(body, { key = privateKey, timestamp = now() } = {}) {
  const raw = Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  const signature = sign(null, Buffer.concat([Buffer.from(timestamp), raw]), key).toString("hex");
  return { raw, headers: { "X-Signature-Ed25519": signature, "X-Signature-Timestamp": timestamp } };
}

function quietConsole() {
  const lines = [];
  const { log, error } = console;
  console.log = (...a) => lines.push(a.join(" "));
  console.error = (...a) => lines.push(a.join(" "));
  return { lines, restore: () => Object.assign(console, { log, error }) };
}

async function withServer(run) {
  const server = createInteractionsServer(PUBLIC_HEX);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function post(base, { raw, headers }, path = INTERACTIONS_PATH) {
  const res = await fetch(`${base}${path}`, { method: "POST", body: raw, headers: { "Content-Type": "application/json", ...headers } });
  return { status: res.status, body: await res.json() };
}

// ---------------------------------------------------------------------------------------------- settings

test("WEBHOOK_URL switches to the interactions endpoint; the gateway stays the default", () => {
  const base = { DISCORD_TOKEN: TOKEN };
  assert.equal(loadSettings(base).mode, "gateway");
  const settings = loadSettings({ ...base, WEBHOOK_URL: `${URL_BASE}/`, PORT: "9000", DISCORD_PUBLIC_KEY: PUBLIC_HEX.toUpperCase() });
  assert.equal(settings.mode, "interactions");
  assert.equal(settings.webhookUrl, URL_BASE);
  assert.equal(settings.port, 9000);
  assert.equal(settings.publicKey, PUBLIC_HEX);
  assert.throws(() => loadSettings({ ...base, WEBHOOK_URL: "http://bot.example.test" }), /WEBHOOK_URL must be an https/);
  assert.throws(() => loadSettings({ ...base, DISCORD_PUBLIC_KEY: "not-a-key" }), /DISCORD_PUBLIC_KEY must be 64/);
  assert.throws(() => loadSettings({ ...base, PORT: "0" }), /PORT must be/);
});

// ---------------------------------------------------------------------------------------------- the signature

test("only a request signed with the application's key over the timestamp and the body passes", () => {
  const key = publicKeyFrom(PUBLIC_HEX);
  const { raw, headers } = signed({ type: 1 });
  const signature = headers["X-Signature-Ed25519"];
  const timestamp = headers["X-Signature-Timestamp"];
  assert.equal(isSigned(key, signature, timestamp, raw), true);
  assert.equal(isSigned(key, signature, String(Number(timestamp) + 1), raw), false); // another timestamp
  assert.equal(isSigned(key, signature, timestamp, Buffer.from('{"type":2}')), false); // another body
  assert.equal(isSigned(key, signed({ type: 1 }, { key: other.privateKey }).headers["X-Signature-Ed25519"], timestamp, raw), false);
  for (const bad of [undefined, "", "zz", "00".repeat(64)]) assert.equal(isSigned(key, bad, timestamp, raw), false);
  assert.equal(isSigned(key, signature, undefined, raw), false);
  assert.throws(() => publicKeyFrom("abcd"), /32 bytes/);
});

// ---------------------------------------------------------------------------------------------- the answers

test("PING gets PONG and the commands their answers", () => {
  assert.deepEqual(respond({ type: InteractionType.Ping }), { type: InteractionResponseType.Pong });
  assert.equal(InteractionType.Ping, 1);
  assert.equal(InteractionResponseType.Pong, 1);
  const command = (name, who) => respond({ type: InteractionType.ApplicationCommand, data: { name }, ...who });
  assert.deepEqual(command("ping", { member: { user: { username: "ada" } } }), {
    type: InteractionResponseType.ChannelMessageWithSource,
    data: { content: "Pong!" },
  });
  assert.equal(command("hello", { user: { username: "ada" } }).data.content, "Hello, ada!"); // a direct message
  assert.deepEqual(command("other", {}).data, { content: UNKNOWN_COMMAND, flags: MessageFlags.Ephemeral });
  assert.equal(respond({ type: InteractionType.MessageComponent }), null);
});

test("the endpoint answers PING and the commands, and refuses anything unsigned with 401", async () => {
  await withServer(async (base) => {
    assert.deepEqual(await post(base, signed({ type: 1 })), { status: 200, body: { type: 1 } });
    const ping = await post(base, signed({ type: 2, data: { name: "ping" }, member: { user: { username: "ada" } } }));
    assert.deepEqual(ping, { status: 200, body: { type: 4, data: { content: "Pong!" } } });
    const hello = await post(base, signed({ type: 2, data: { name: "hello" }, user: { username: "ada" } }));
    assert.equal(hello.body.data.content, "Hello, ada!");
    // a wrong key, no headers, a body changed after signing
    assert.equal((await post(base, signed({ type: 1 }, { key: other.privateKey }))).status, 401);
    assert.equal((await post(base, { raw: Buffer.from('{"type":1}'), headers: {} })).status, 401);
    const changed = signed({ type: 1 });
    assert.equal((await post(base, { raw: Buffer.from('{"type":2}'), headers: changed.headers })).status, 401);
    // signed but not something this bot handles, or not JSON
    assert.equal((await post(base, signed({ type: 3 }))).status, 400);
    assert.equal((await post(base, signed("not json"))).status, 400);
    // elsewhere, another method, too large
    assert.equal((await post(base, signed({ type: 1 }), "/other")).status, 404);
    assert.equal((await fetch(`${base}${INTERACTIONS_PATH}`)).status, 405);
  });
});

test("a signed request is answered only while its timestamp is recent: an old one sent again is refused", async () => {
  const at = 1_800_000_000_000;
  const seconds = String(at / 1000);
  assert.equal(isFresh(seconds, at), true);
  assert.equal(isFresh(String(at / 1000 - MAX_CLOCK_SKEW_SECONDS), at), true);
  assert.equal(isFresh(String(at / 1000 - MAX_CLOCK_SKEW_SECONDS - 1), at), false);
  assert.equal(isFresh(String(at / 1000 + MAX_CLOCK_SKEW_SECONDS + 1), at), false);
  for (const bad of [undefined, "", "soon", "1.5", "-1"]) assert.equal(isFresh(bad, at), false);
  await withServer(async (base) => {
    const old = String(Math.floor(Date.now() / 1000) - MAX_CLOCK_SKEW_SECONDS - 60);
    const future = String(Math.floor(Date.now() / 1000) + MAX_CLOCK_SKEW_SECONDS + 60);
    for (const timestamp of [old, future]) {
      const refused = await post(base, signed({ type: 1 }, { timestamp }));
      assert.deepEqual(refused, { status: 401, body: { error: "request timestamp too old or too new" } });
    }
  });
});

// a request sent with http, the body written in pieces; resolves with the status (or the error) and the bytes written
function sendLarge(base, { total, chunk = 64 * 1024, length }) {
  return new Promise((resolve) => {
    const headers = { "Content-Type": "application/json" };
    if (length !== undefined) headers["Content-Length"] = String(length);
    const req = http.request(`${base}${INTERACTIONS_PATH}`, { method: "POST", headers });
    let written = 0;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      resolve({ ...result, written });
    };
    req.on("response", (res) => {
      res.resume();
      res.on("end", () => finish({ status: res.statusCode, connection: res.headers.connection }));
    });
    req.on("error", (error) => finish({ error: error.code }));
    const pump = () => {
      while (written < total && !done) {
        written += chunk;
        if (!req.write(Buffer.alloc(chunk, 120))) return req.once("drain", pump);
      }
      if (!done) req.end();
    };
    pump();
  });
}

test("a request over the size limit gets 413 at once and the connection is closed, the rest unread", async () => {
  await withServer(async (base) => {
    // the size given up front: refused before the body is read
    const declared = await sendLarge(base, { total: 0, length: MAX_BODY_BYTES + 1 });
    assert.equal(declared.status, 413);
    assert.equal(declared.connection, "close");
    // no size given: refused once the body passes the limit, long before the client is done sending
    const total = 64 * 1024 * 1024;
    const streamed = await sendLarge(base, { total });
    assert.ok(streamed.status === 413 || streamed.error, JSON.stringify(streamed));
    assert.ok(streamed.written < total, `the server read ${streamed.written} of ${total} bytes`);
  });
});

// ---------------------------------------------------------------------------------------------- how it starts

function fakeRest(application, { fail } = {}) {
  const calls = [];
  const rest = {
    setToken(token) {
      this.token = token;
      return this;
    },
    async get(route) {
      calls.push(["get", route, this.token]);
      if (fail) throw fail;
      return application;
    },
    async put(route, options) {
      calls.push(["put", route, options]);
    },
  };
  return { rest, calls };
}

function fakeServer() {
  const server = { listening: null, closed: 0 };
  server.listen = (port, host, done) => {
    server.listening = [port, host];
    done();
  };
  const closing = [];
  server.on = (event, fn) => void (event === "close" && closing.push(fn));
  server.close = () => {
    server.closed++;
    closing.forEach((fn) => fn());
  };
  return server;
}

test("with WEBHOOK_URL the bot reads its application, registers the commands and answers on its port", async () => {
  const out = quietConsole();
  const { rest, calls } = fakeRest({ id: "1234", verify_key: PUBLIC_HEX });
  const server = fakeServer();
  let key;
  const code = await main(
    { DISCORD_TOKEN: TOKEN, WEBHOOK_URL: URL_BASE },
    {
      makeClient: () => assert.fail("no gateway connection in interactions mode"),
      interactions: (settings) =>
        runInteractions(settings, { makeRest: () => rest, makeServer: (k) => ((key = k), server) }),
    },
  );
  out.restore();
  assert.equal(code, 0);
  assert.deepEqual(calls[0], ["get", Routes.currentApplication(), TOKEN]);
  assert.deepEqual(calls[1], ["put", Routes.applicationCommands("1234"), { body: COMMANDS }]);
  assert.equal(key, PUBLIC_HEX); // Discord's verify_key when DISCORD_PUBLIC_KEY is empty
  assert.deepEqual(server.listening, [8080, "0.0.0.0"]);
  assert.ok(out.lines.some((l) => l.includes(`${URL_BASE}/interactions`)));
  assert.ok(!out.lines.join("\n").includes(TOKEN));
});

test("DISCORD_PUBLIC_KEY, when set, is the key used", async () => {
  const out = quietConsole();
  const own = "ab".repeat(32);
  const { rest } = fakeRest({ id: "1234", verify_key: PUBLIC_HEX });
  let key;
  await runInteractions(loadSettings({ DISCORD_TOKEN: TOKEN, WEBHOOK_URL: URL_BASE, DISCORD_PUBLIC_KEY: own, REGISTER_COMMANDS: "false" }), {
    makeRest: () => rest,
    makeServer: (k) => ((key = k), fakeServer()),
  });
  out.restore();
  assert.equal(key, own);
});

test("a rejected token, or no key to check with, stops with a clear message", async () => {
  const settings = loadSettings({ DISCORD_TOKEN: TOKEN, WEBHOOK_URL: URL_BASE });
  let out = quietConsole();
  const refused = Object.assign(new Error(`401: Unauthorized ${TOKEN}`), { status: 401 });
  assert.equal(await runInteractions(settings, { makeRest: () => fakeRest({}, { fail: refused }).rest, makeServer: () => assert.fail() }), 1);
  out.restore();
  assert.deepEqual(out.lines, [TOKEN_REJECTED]);
  out = quietConsole();
  const down = Object.assign(new Error(`connect ETIMEDOUT ${TOKEN}`), { status: undefined });
  assert.equal(await runInteractions(settings, { makeRest: () => fakeRest({}, { fail: down }).rest, makeServer: () => assert.fail() }), 1);
  out.restore();
  assert.ok(!out.lines.join("\n").includes(TOKEN) && /ETIMEDOUT/.test(out.lines.join("\n")));
  out = quietConsole();
  assert.equal(await runInteractions(settings, { makeRest: () => fakeRest({ id: "1234" }).rest, makeServer: () => assert.fail() }), 1);
  out.restore();
  assert.deepEqual(out.lines, [PUBLIC_KEY_UNREADABLE]);
});

// ---------------------------------------------------------------------------------------------- the heartbeat

test("each interaction answered is a heartbeat, a refused request never is", async () => {
  const beats = [];
  const server = createInteractionsServer(PUBLIC_HEX, (what) => beats.push(what));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await post(base, signed({ type: 1 }, { key: other.privateKey }))).status, 401);
    assert.equal((await post(base, signed({ type: 3 }))).status, 400);
    assert.deepEqual(beats, []);
    assert.equal((await post(base, signed({ type: 1 }))).status, 200);
    assert.deepEqual(beats, ["interaction"]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("the interactions endpoint beats once it has read its application, and reads it again now and then", async () => {
  const out = quietConsole();
  const beats = [];
  const { rest, calls } = fakeRest({ id: "1234", verify_key: PUBLIC_HEX });
  const server = fakeServer();
  let watched;
  let stopped = 0;
  let beatGiven;
  const code = await runInteractions(loadSettings({ DISCORD_TOKEN: TOKEN, WEBHOOK_URL: URL_BASE, REGISTER_COMMANDS: "false" }), {
    makeRest: () => rest,
    makeServer: (k, beat) => ((beatGiven = beat), server),
    beat: (what) => beats.push(what),
    watch: (check, beat, what) => {
      watched = { check, what };
      return () => void stopped++;
    },
  });
  out.restore();
  assert.equal(code, 0);
  assert.deepEqual(beats, ["application"]);
  beatGiven("interaction");
  assert.deepEqual(beats, ["application", "interaction"]);
  assert.equal(watched.what, "application");
  assert.equal(await watched.check(), true);
  assert.deepEqual(calls.at(-1), ["get", Routes.currentApplication(), TOKEN]);
  server.close();
  assert.equal(stopped, 1);
});
