// The bot without Telegram: settings, the handlers' answers (API calls caught by a grammY transformer), the mode it
// starts in, the webhook server and its secret, and messages that never show the token.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Bot, GrammyError, HttpError } from "grammy";
import { heartbeatTransformer, main, TOKEN_REJECTED, WEBHOOK_PATH, webhookHealthy, webhookServer } from "./app.js";
import { createBot, describeError, HELP_TEXT, startText } from "./bot.js";
import { createHeartbeat, every } from "./heartbeat.js";
import { loadSettings, SettingsError } from "./settings.js";

const TOKEN = "123456:test-token-not-real";
const WEBHOOK = { TELEGRAM_BOT_TOKEN: TOKEN, WEBHOOK_URL: "https://bot.example.net/", WEBHOOK_SECRET: "s3cr3t_-x" };
const ME = { id: 1, is_bot: true, first_name: "Test", username: "test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false };

// A bot whose API calls are answered here: each call is recorded, nothing leaves the computer.
function offlineBot(token = TOKEN, answer = () => ({ ok: true, result: true })) {
  const calls = [];
  const bot = createBot(token);
  bot.botInfo = ME;
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return answer(method, payload);
  });
  return { bot, calls };
}

function update(text, id = 1) {
  return { update_id: id, message: { message_id: id, date: 0, chat: { id: 7, type: "private", first_name: "Ada" }, from: { id: 7, is_bot: false, first_name: "Ada" }, text, ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] } : {}) } };
}

// ---------------------------------------------------------------- settings

test("long polling without an address, webhook with one", () => {
  const polling = loadSettings({ TELEGRAM_BOT_TOKEN: ` ${TOKEN} ` });
  assert.equal(polling.token, TOKEN);
  assert.equal(polling.mode, "polling");
  assert.equal(polling.port, 8080);
  const webhook = loadSettings({ ...WEBHOOK, PORT: "3000" });
  assert.equal(webhook.mode, "webhook");
  assert.equal(webhook.webhookUrl, "https://bot.example.net");
  assert.equal(webhook.port, 3000);
});

test("a missing token names the variable", () => {
  for (const env of [{}, { TELEGRAM_BOT_TOKEN: "" }, { TELEGRAM_BOT_TOKEN: "  " }]) {
    assert.throws(() => loadSettings(env), (err) => err instanceof SettingsError && /TELEGRAM_BOT_TOKEN/.test(err.message));
  }
});

test("wrong webhook settings name the variable, never the value", () => {
  for (const [change, name] of [
    [{ WEBHOOK_URL: "http://bot.example.net" }, "WEBHOOK_URL"],
    [{ WEBHOOK_SECRET: "" }, "WEBHOOK_SECRET"],
    [{ WEBHOOK_SECRET: "has space" }, "WEBHOOK_SECRET"],
    [{ PORT: "70000" }, "PORT"],
  ]) {
    assert.throws(
      () => loadSettings({ ...WEBHOOK, ...change }),
      (err) => err instanceof SettingsError && err.message.includes(name) && !err.message.includes(TOKEN),
    );
  }
});

// ---------------------------------------------------------------- handlers

test("start greets by name, help explains, other text comes back", async () => {
  const { bot, calls } = offlineBot();
  await bot.handleUpdate(update("/start", 1));
  await bot.handleUpdate(update("/help", 2));
  await bot.handleUpdate(update("ping", 3));
  const sent = calls.filter((c) => c.method === "sendMessage").map((c) => c.payload.text);
  assert.deepEqual(sent, [startText("Ada"), HELP_TEXT, "ping"]);
  assert.ok(startText(undefined).startsWith("Hello! "));
});

test("an error in a handler is logged without the token", () => {
  assert.equal(describeError(new Error(`failed for ${TOKEN}`), TOKEN), "Error: failed for [token hidden]");
  const grammy = new GrammyError("Call to 'getMe' failed!", { ok: false, error_code: 401, description: "Unauthorized" }, "getMe", {});
  assert.equal(describeError(grammy, TOKEN), "Call to 'getMe' failed! (401: Unauthorized)");
  const http = new HttpError("Network request for 'getMe' failed!", new Error(`https://api.telegram.org/bot${TOKEN}/getMe`));
  assert.equal(describeError(http, TOKEN), "Network request for 'getMe' failed!");
});

// ---------------------------------------------------------------- how it starts

const servers = [];
after(() => servers.forEach((s) => s.close()));

function quietConsole() {
  const lines = [];
  const { log, error } = console;
  console.log = (...a) => lines.push(a.join(" "));
  console.error = (...a) => lines.push(a.join(" "));
  return { lines, restore: () => Object.assign(console, { log, error }) };
}

test("polling by default", async () => {
  const out = quietConsole();
  let started = 0;
  const code = await main({ TELEGRAM_BOT_TOKEN: TOKEN }, { makeBot: (token) => Object.assign(createBot(token), { start: async () => void started++ }) });
  out.restore();
  assert.equal(code, 0);
  assert.equal(started, 1);
});

test("a missing token stops with a clear message", async () => {
  const out = quietConsole();
  const code = await main({}, { makeBot: () => assert.fail("no bot without a token") });
  out.restore();
  assert.equal(code, 1);
  assert.match(out.lines.join("\n"), /Bot token missing: set TELEGRAM_BOT_TOKEN/);
});

test("a rejected token stops with a clear message", async () => {
  const out = quietConsole();
  const rejected = new GrammyError("Call to 'getMe' failed!", { ok: false, error_code: 401, description: "Unauthorized" }, "getMe", {});
  const code = await main({ TELEGRAM_BOT_TOKEN: TOKEN }, { makeBot: (token) => Object.assign(createBot(token), { start: async () => { throw rejected; } }) });
  out.restore();
  assert.equal(code, 1);
  assert.ok(out.lines.includes(TOKEN_REJECTED));
  assert.ok(!out.lines.join("\n").includes(TOKEN));
});

test("webhook mode sets the webhook with its secret and listens on PORT", async () => {
  const out = quietConsole();
  const { bot, calls } = offlineBot();
  const code = await main(
    { ...WEBHOOK, PORT: "18080" },
    { makeBot: () => Object.assign(bot, { init: async () => {} }), opened: (server) => servers.push(server) },
  ).finally(() => out.restore());
  assert.equal(code, 0);
  const set = calls.find((c) => c.method === "setWebhook");
  assert.equal(set.payload.url, `https://bot.example.net${WEBHOOK_PATH}`);
  assert.equal(set.payload.secret_token, "s3cr3t_-x");
  assert.equal(servers.at(-1).address().port, 18080);
});

async function serve(bot, secret) {
  const server = webhookServer(bot, secret);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test("the webhook server answers only Telegram's requests", async () => {
  const { bot, calls } = offlineBot();
  const base = await serve(bot, "s3cr3t_-x");
  const post = (headers, body = update("hello", 9)) => fetch(`${base}${WEBHOOK_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({})).status, 401);
  assert.equal((await post({ "x-telegram-bot-api-secret-token": "wrong" })).status, 401);
  assert.equal((await fetch(`${base}/`)).status, 404);
  assert.equal((await fetch(`${base}${WEBHOOK_PATH}`)).status, 404);
  const ok = await post({ "x-telegram-bot-api-secret-token": "s3cr3t_-x" });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls.filter((c) => c.method === "sendMessage").map((c) => c.payload.text), ["hello"]);
});

test("the bot class is grammY's", () => {
  assert.ok(createBot(TOKEN) instanceof Bot);
});

// ---------------------------------------------------------------- the heartbeat

function recorder() {
  const lines = [];
  const clock = { now: 1000 };
  const beat = createHeartbeat({ write: (line) => lines.push(line), now: () => clock.now });
  return { lines, clock, beat };
}

test("the heartbeat is one fixed line, at most once a minute", () => {
  const { lines, clock, beat } = recorder();
  assert.equal(beat("getUpdates"), true);
  clock.now += 30_000;
  assert.equal(beat("getUpdates"), false);
  clock.now += 31_000;
  assert.equal(beat("update"), true);
  assert.deepEqual(lines, ["bot-heartbeat getUpdates", "bot-heartbeat update"]);
  assert.ok(!lines.join("\n").includes(TOKEN));
});

test("each answer to getUpdates is a heartbeat, nothing else is", async () => {
  const beats = [];
  const transformer = heartbeatTransformer((what) => beats.push(what));
  await transformer(async () => ({ ok: true, result: [] }), "getUpdates", {});
  await transformer(async () => ({ ok: false, error_code: 409, description: "Conflict" }), "getUpdates", {});
  await transformer(async () => ({ ok: true, result: true }), "sendMessage", {});
  assert.deepEqual(beats, ["getUpdates"]);
});

test("long polling beats on getUpdates", async () => {
  const beats = [];
  const { bot } = offlineBot(TOKEN, (method) => ({ ok: true, result: method === "getUpdates" ? [] : true }));
  const code = await main({ TELEGRAM_BOT_TOKEN: TOKEN }, { makeBot: () => Object.assign(bot, { start: async () => {} }), beat: (what) => beats.push(what) });
  assert.equal(code, 0);
  await bot.api.getUpdates({ offset: 0, timeout: 0 });
  assert.deepEqual(beats, ["getUpdates"]);
});

test("a webhook is healthy when it is ours and Telegram could deliver to it lately", () => {
  const url = `https://bot.example.net${WEBHOOK_PATH}`;
  assert.equal(webhookHealthy({ url }, url, 1000), true);
  assert.equal(webhookHealthy({ url, last_error_date: 1000 - 30 }, url, 1000), false);
  assert.equal(webhookHealthy({ url, last_error_date: 1000 - 300 }, url, 1000), true);
  assert.equal(webhookHealthy({ url: "https://elsewhere.example.net/telegram" }, url, 1000), false);
  assert.equal(webhookHealthy({ url: "" }, url, 1000), false);
});

test("webhook mode beats once the webhook is set and watches it until the server closes", async () => {
  const out = quietConsole();
  const beats = [];
  let check;
  let stopped = 0;
  const { bot } = offlineBot(TOKEN, (method) => ({ ok: true, result: method === "getWebhookInfo" ? { url: `https://bot.example.net${WEBHOOK_PATH}`, pending_update_count: 0, has_custom_certificate: false } : true }));
  let server;
  const code = await main(
    { ...WEBHOOK, PORT: "18081" },
    {
      makeBot: () => Object.assign(bot, { init: async () => {} }),
      opened: (s) => (server = s),
      beat: (what) => beats.push(what),
      watch: (fn, beat, what) => {
        check = { fn, beat, what };
        return () => void stopped++;
      },
    },
  ).finally(() => out.restore());
  assert.equal(code, 0);
  assert.deepEqual(beats, ["webhook"]);
  assert.equal(check.what, "webhook");
  assert.equal(await check.fn(), true);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(stopped, 1);
});

test("the webhook server beats on each update it handles, never on a refused request", async () => {
  const beats = [];
  const { bot } = offlineBot();
  const server = webhookServer(bot, "s3cr3t_-x", (what) => beats.push(what));
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (headers) => fetch(`${base}${WEBHOOK_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(update("hi", 11)) });
  assert.equal((await post({ "x-telegram-bot-api-secret-token": "wrong" })).status, 401);
  assert.deepEqual(beats, []);
  assert.equal((await post({ "x-telegram-bot-api-secret-token": "s3cr3t_-x" })).status, 200);
  assert.deepEqual(beats, ["update"]);
});

test("the watch checks now and then and beats only on a good answer", async () => {
  const beats = [];
  let tick;
  let cleared = 0;
  const answers = [true, false];
  const stop = every(
    async () => {
      const next = answers.shift();
      if (next === undefined) throw new Error("network");
      return next;
    },
    (what) => beats.push(what),
    "webhook",
    { setTimer: (fn, ms) => ((tick = fn), { ms }), clearTimer: () => void cleared++ },
  );
  await tick();
  await tick();
  await tick(); // a failed check only skips the beat
  stop();
  assert.deepEqual(beats, ["webhook"]);
  assert.equal(cleared, 1);
});
