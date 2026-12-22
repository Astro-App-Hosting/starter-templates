// The bot without Discord: settings, the commands' answers, how it logs in, registers its commands and stops, and
// messages that never show the token.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { Client, DiscordjsError, DiscordjsErrorCodes, Events, GatewayCloseCodes, GatewayIntentBits, Routes } from "discord.js";
import { describeError, GATEWAY_CHECK_SECONDS, gatewayAcknowledged, INTENTS_REFUSED, main, TOKEN_REJECTED } from "./app.js";
import { answer, COMMANDS, createClient, handleInteraction, registerCommands } from "./bot.js";
import { loadSettings, SettingsError } from "./settings.js";

const TOKEN = "test.token.not-real";

function quietConsole() {
  const lines = [];
  const { log, error } = console;
  console.log = (...a) => lines.push(a.join(" "));
  console.error = (...a) => lines.push(a.join(" "));
  return { lines, restore: () => Object.assign(console, { log, error }) };
}

// A stand-in for discord.js's Client: an event emitter whose login is decided by the test
function fakeClient(login) {
  const client = new EventEmitter();
  client.login = login;
  client.destroyed = 0;
  client.destroy = async () => void client.destroyed++;
  return client;
}

// ---------------------------------------------------------------- settings

test("the token is needed and named when missing", () => {
  assert.deepEqual(loadSettings({ DISCORD_TOKEN: ` ${TOKEN} ` }), {
    token: TOKEN,
    registerCommands: true,
    mode: "gateway",
    webhookUrl: "",
    publicKey: "",
    port: 8080,
  });
  for (const env of [{}, { DISCORD_TOKEN: "" }, { DISCORD_TOKEN: " " }]) {
    assert.throws(() => loadSettings(env), (err) => err instanceof SettingsError && /DISCORD_TOKEN/.test(err.message));
  }
  assert.equal(loadSettings({ DISCORD_TOKEN: TOKEN, REGISTER_COMMANDS: "false" }).registerCommands, false);
  assert.throws(() => loadSettings({ DISCORD_TOKEN: TOKEN, REGISTER_COMMANDS: "maybe" }), /REGISTER_COMMANDS/);
});

// ---------------------------------------------------------------- commands

test("the commands answer", async () => {
  assert.equal(answer("ping", "ada"), "Pong!");
  assert.equal(answer("hello", "ada"), "Hello, ada!");
  assert.equal(answer("other", "ada"), null);
  const replies = [];
  const interaction = (commandName, chat = true) => ({ commandName, isChatInputCommand: () => chat, user: { username: "ada" }, reply: async (text) => void replies.push(text) });
  await handleInteraction(interaction("ping"));
  await handleInteraction(interaction("hello"));
  await handleInteraction(interaction("ping", false)); // a button or a menu: not a slash command
  assert.deepEqual(replies, ["Pong!", "Hello, ada!"]);
  assert.deepEqual(COMMANDS.map((c) => c.name), ["ping", "hello"]);
});

test("the client asks only for the Guilds intent", () => {
  const client = createClient();
  assert.ok(client instanceof Client);
  assert.equal(client.options.intents.bitfield, GatewayIntentBits.Guilds);
  assert.equal(client.listenerCount(Events.InteractionCreate), 1);
});

test("commands are registered for the application, as discord.js's example does", async () => {
  const puts = [];
  const rest = { setToken(token) { this.token = token; return this; }, async put(route, options) { puts.push({ route, options, token: this.token }); } };
  await registerCommands(TOKEN, "1234", () => rest);
  assert.deepEqual(puts, [{ route: Routes.applicationCommands("1234"), options: { body: COMMANDS }, token: TOKEN }]);
});

// ---------------------------------------------------------------- how it starts

test("it logs in, and registers the commands once ready", async () => {
  const out = quietConsole();
  const registered = [];
  let client;
  const code = await main(
    { DISCORD_TOKEN: TOKEN },
    { makeClient: () => (client = fakeClient(async () => TOKEN)), register: async (...args) => void registered.push(args) },
  );
  client.emit(Events.ClientReady, { user: { tag: "bot#0001" }, application: { id: "1234" } });
  await new Promise((resolve) => setImmediate(resolve));
  out.restore();
  assert.equal(code, 0);
  assert.deepEqual(registered, [[TOKEN, "1234"]]);
  assert.ok(out.lines.includes("Logged in as bot#0001"));
});

test("a missing token stops with a clear message", async () => {
  const out = quietConsole();
  const code = await main({}, { makeClient: () => assert.fail("no client without a token") });
  out.restore();
  assert.equal(code, 1);
  assert.match(out.lines.join("\n"), /Bot token missing: set DISCORD_TOKEN/);
});

test("a rejected token stops with a clear message", async () => {
  const out = quietConsole();
  let client;
  const code = await main({ DISCORD_TOKEN: TOKEN }, { makeClient: () => (client = fakeClient(async () => { throw new DiscordjsError(DiscordjsErrorCodes.TokenInvalid); })) });
  out.restore();
  assert.equal(code, 1);
  assert.ok(out.lines.includes(TOKEN_REJECTED));
  assert.equal(client.destroyed, 1);
});

test("a close it cannot recover from says why and stops", async () => {
  const out = quietConsole();
  let client;
  await main({ DISCORD_TOKEN: TOKEN, REGISTER_COMMANDS: "false" }, { makeClient: () => (client = fakeClient(async () => TOKEN)) });
  client.emit(Events.ShardDisconnect, { code: GatewayCloseCodes.DisallowedIntents }, 0);
  out.restore();
  assert.ok(out.lines.includes(INTENTS_REFUSED));
  assert.equal(process.exitCode, 1);
  assert.equal(client.destroyed, 1);
  process.exitCode = 0;
});

test("errors are written without the token", () => {
  assert.equal(describeError(new Error(`bad ${TOKEN}`), TOKEN), "Error: bad [token hidden]");
});

// ---------------------------------------------------------------- the heartbeat

test("a heartbeat Discord acknowledged on any shard is newer than the last look", () => {
  const shards = new Map([
    [0, { id: 0, lastPingTimestamp: -1 }],
    [1, { id: 1, lastPingTimestamp: -1 }],
  ]);
  const client = { ws: { shards } };
  const seen = new Map();
  assert.equal(gatewayAcknowledged(client, seen), false); // none yet
  shards.get(1).lastPingTimestamp = 5000;
  assert.equal(gatewayAcknowledged(client, seen), true);
  assert.equal(gatewayAcknowledged(client, seen), false); // the same one again
  shards.get(0).lastPingTimestamp = 6000;
  assert.equal(gatewayAcknowledged(client, seen), true);
  assert.equal(gatewayAcknowledged(fakeClient(async () => TOKEN), seen), false); // no gateway yet
});

test("the gateway bot beats when ready and on each acknowledged heartbeat, and stops looking when it stops", async () => {
  const out = quietConsole();
  const beats = [];
  let watched;
  let stopped = 0;
  let client;
  const code = await main(
    { DISCORD_TOKEN: TOKEN, REGISTER_COMMANDS: "false" },
    {
      makeClient: () => (client = Object.assign(fakeClient(async () => TOKEN), { ws: { shards: new Map([[0, { id: 0, lastPingTimestamp: -1 }]]) } })),
      beat: (what) => beats.push(what),
      watch: (check, beat, what, options) => {
        watched = { check, what, options };
        return () => void stopped++;
      },
    },
  );
  assert.equal(code, 0);
  client.emit(Events.ClientReady, { user: { tag: "bot#0001" }, application: { id: "1234" } });
  assert.deepEqual(beats, ["ready"]);
  assert.equal(watched.what, "gateway");
  assert.equal(watched.options.everySeconds, GATEWAY_CHECK_SECONDS);
  assert.equal(await watched.check(), false);
  client.ws.shards.get(0).lastPingTimestamp = 1234;
  assert.equal(await watched.check(), true);
  client.emit(Events.ShardDisconnect, { code: GatewayCloseCodes.AuthenticationFailed }, 0);
  out.restore();
  assert.equal(stopped, 1);
  process.exitCode = 0;
});

test("a token refused at login stops the heartbeat's look too", async () => {
  const out = quietConsole();
  let stopped = 0;
  const code = await main(
    { DISCORD_TOKEN: TOKEN },
    {
      makeClient: () => fakeClient(async () => { throw new DiscordjsError(DiscordjsErrorCodes.TokenInvalid); }),
      beat: () => true,
      watch: () => () => void stopped++,
    },
  );
  out.restore();
  assert.equal(code, 1);
  assert.equal(stopped, 1);
});
