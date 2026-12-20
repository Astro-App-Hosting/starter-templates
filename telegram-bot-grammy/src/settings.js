// Settings from the environment.
//
// TELEGRAM_BOT_TOKEN is the token BotFather gave you. With WEBHOOK_URL empty the bot uses long polling: it asks
// Telegram for new messages itself and needs no address of its own. When the app has an HTTPS address, the platform
// sets WEBHOOK_URL to it and the bot switches to webhook mode: Telegram sends each message to that address, with
// WEBHOOK_SECRET in a header so the bot can tell Telegram's requests from anyone else's.
//
// An optional variable that is unset or empty takes its default. A value that is set but wrong stops the bot with
// the variable's name, never with its value.

export const TOKEN_NAME = "TELEGRAM_BOT_TOKEN";
// Telegram's rule for a webhook's secret token: 1 to 256 characters, letters, digits, "_" and "-" (Bot API
// setWebhook secret_token)
const SECRET = /^[A-Za-z0-9_-]{1,256}$/;
export const DEFAULT_PORT = 8080;

export class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = "SettingsError";
  }
}

function port(env) {
  const raw = String(env.PORT ?? "").trim();
  if (raw === "") return DEFAULT_PORT;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(value >= 1 && value <= 65535)) {
    throw new SettingsError(`PORT must be a whole number from 1 to 65535, such as ${DEFAULT_PORT}`);
  }
  return value;
}

export function loadSettings(env = process.env) {
  const token = String(env[TOKEN_NAME] ?? "").trim();
  if (!token) {
    throw new SettingsError(
      `Bot token missing: set ${TOKEN_NAME} in the app's variables to the token BotFather gave you, then restart the app.`,
    );
  }
  const webhookUrl = String(env.WEBHOOK_URL ?? "").trim().replace(/\/+$/, "");
  const webhookSecret = String(env.WEBHOOK_SECRET ?? "").trim();
  if (webhookUrl) {
    if (!webhookUrl.startsWith("https://")) {
      throw new SettingsError("WEBHOOK_URL must be an https:// address, or empty for long polling");
    }
    if (!SECRET.test(webhookSecret)) {
      throw new SettingsError("WEBHOOK_SECRET must be set with WEBHOOK_URL: 1 to 256 letters, digits, '_' or '-'");
    }
  }
  return { token, webhookUrl, webhookSecret, port: port(env), mode: webhookUrl ? "webhook" : "polling" };
}
