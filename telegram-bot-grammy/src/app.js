// How the bot starts: long polling by default, a webhook server when WEBHOOK_URL is set (see settings.js).
import { createServer } from "node:http";
import { GrammyError, webhookCallback } from "grammy";
import { createBot, describeError } from "./bot.js";
import { loadSettings, SettingsError, TOKEN_NAME } from "./settings.js";

// Telegram sends webhook requests to <WEBHOOK_URL>/telegram
export const WEBHOOK_PATH = "/telegram";

export const TOKEN_REJECTED =
  `Bot token rejected: Telegram did not accept ${TOKEN_NAME}. Copy the token from BotFather again, replace it in ` +
  "the app's variables, then restart the app.";

// Telegram answers 401 for a token that is not valid, and 404 for one that is not even shaped like a token
const isRejectedToken = (err) => err instanceof GrammyError && (err.error_code === 401 || err.error_code === 404);

// A plain Node server: Telegram's requests to WEBHOOK_PATH go to grammY, which refuses (401) any request without the
// secret; everything else is 404.
export function webhookServer(bot, secretToken) {
  const handle = webhookCallback(bot, "http", { secretToken });
  return createServer((req, res) => {
    if (req.method === "POST" && req.url === WEBHOOK_PATH) {
      handle(req, res).catch((err) => {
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

// ``opened`` receives the webhook server once it listens (by default it is closed on SIGINT and SIGTERM)
export async function main(env = process.env, { makeBot = createBot, opened = (server) => stopOnSignals(() => server.close()) } = {}) {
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
  try {
    if (settings.mode === "webhook") {
      await bot.init(); // checks the token before the webhook is set
      await bot.api.setWebhook(`${settings.webhookUrl}${WEBHOOK_PATH}`, { secret_token: settings.webhookSecret });
      const server = webhookServer(bot, settings.webhookSecret);
      await new Promise((resolve) => server.listen(settings.port, "0.0.0.0", resolve));
      console.log(`Starting in webhook mode on port ${settings.port}`);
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
