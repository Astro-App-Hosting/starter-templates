// How the bot starts: long polling by default, a webhook server when WEBHOOK_URL is set (see settings.js).
import { createServer } from "node:http";
import { GrammyError, webhookCallback } from "grammy";
import { createBot, describeError } from "./bot.js";
import { createHeartbeat, every, HEARTBEAT_SECONDS } from "./heartbeat.js";
import { loadSettings, SettingsError, TOKEN_NAME } from "./settings.js";

// Telegram sends webhook requests to <WEBHOOK_URL>/telegram
export const WEBHOOK_PATH = "/telegram";

export const TOKEN_REJECTED =
  `Bot token rejected: Telegram did not accept ${TOKEN_NAME}. Copy the token from BotFather again, replace it in ` +
  "the app's variables, then restart the app.";

// Telegram answers 401 for a token that is not valid, and 404 for one that is not even shaped like a token
const isRejectedToken = (err) => err instanceof GrammyError && (err.error_code === 401 || err.error_code === 404);

// The heartbeat with long polling: each answer Telegram gives to getUpdates (with or without new messages), seen by a
// grammY transformer around every API call
export function heartbeatTransformer(beat) {
  return async (prev, method, payload, signal) => {
    const result = await prev(method, payload, signal);
    if (method === "getUpdates" && result?.ok) beat("getUpdates");
    return result;
  };
}

// What Telegram's getWebhookInfo says: the webhook is ours and Telegram could deliver to it lately (no delivery error
// in the last everySeconds). nowSeconds is Unix time, as Telegram's last_error_date.
export function webhookHealthy(info, expectedUrl, nowSeconds, everySeconds = HEARTBEAT_SECONDS) {
  if (!info?.url || info.url !== expectedUrl) return false;
  return !info.last_error_date || nowSeconds - info.last_error_date > everySeconds;
}

// A plain Node server: Telegram's requests to WEBHOOK_PATH go to grammY, which refuses (401) any request without the
// secret; everything else is 404. Each update handled (answered 200) is a heartbeat.
export function webhookServer(bot, secretToken, beat = () => false) {
  const handle = webhookCallback(bot, "http", { secretToken });
  return createServer((req, res) => {
    if (req.method === "POST" && req.url === WEBHOOK_PATH) {
      handle(req, res).then(() => {
        if (res.statusCode === 200) beat("update");
      }, (err) => {
        console.error(`Webhook request failed: ${describeError(err, bot.token)}`);
        if (!res.headersSent) res.writeHead(500).end();
      });
      return;
    }
    res.writeHead(404).end();
  });
}

function stopOnSignals(stop) {
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);
}

// ``opened`` receives the webhook server once it listens (by default it is closed on SIGINT and SIGTERM). ``beat``
// writes the heartbeat (heartbeat.js) and ``watch`` runs the webhook's check now and then.
export async function main(
  env = process.env,
  { makeBot = createBot, opened = (server) => stopOnSignals(() => server.close()), beat = createHeartbeat(), watch = every } = {},
) {
  let settings;
  try {
    settings = loadSettings(env);
  } catch (err) {
    if (err instanceof SettingsError) {
      console.error(err.message);
      return 1;
    }
    throw err;
  }
  const bot = makeBot(settings.token);
  bot.api.config.use(heartbeatTransformer(beat));
  try {
    if (settings.mode === "webhook") {
      const url = `${settings.webhookUrl}${WEBHOOK_PATH}`;
      await bot.init(); // checks the token before the webhook is set
      await bot.api.setWebhook(url, { secret_token: settings.webhookSecret });
      beat("webhook");
      const server = webhookServer(bot, settings.webhookSecret, beat);
      await new Promise((resolve) => server.listen(settings.port, "0.0.0.0", resolve));
      console.log(`Starting in webhook mode on port ${settings.port}`);
      // nothing comes back from Telegram while nobody writes to the bot: ask about the webhook now and then
      const stopWatch = watch(async () => webhookHealthy(await bot.api.getWebhookInfo(), url, Date.now() / 1000), beat, "webhook");
      server.on("close", stopWatch);
      opened(server);
      return 0;
    }
    console.log("Starting with long polling");
    stopOnSignals(() => bot.stop());
    // bot.start removes a webhook set earlier, then polls until bot.stop()
    await bot.start({ onStart: (me) => console.log(`Running as @${me.username}`) });
    return 0;
  } catch (err) {
    console.error(isRejectedToken(err) ? TOKEN_REJECTED : `The bot stopped: ${describeError(err, settings.token)}`);
    return 1;
  }
}
