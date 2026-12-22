// Settings from the environment. DISCORD_TOKEN is the bot's token from the Discord Developer Portal (your
// application, Bot).
//
// Two ways to get the slash commands:
// - the gateway (the default, WEBHOOK_URL empty): the bot connects to Discord itself and needs no address or port;
// - an interactions endpoint (WEBHOOK_URL set to the app's https:// address): Discord sends each command to
//   <WEBHOOK_URL>/interactions and the bot answers on PORT (8080 by default). The bot checks every request's
//   signature with the application's Public Key: DISCORD_PUBLIC_KEY, or, left empty, the key Discord gives the bot
//   when it starts.
//
// A value that is wrong stops the bot with the variable's name, never with its value.

export const TOKEN_NAME = "DISCORD_TOKEN";
export const DEFAULT_PORT = 8080;

export class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = "SettingsError";
  }
}

// REGISTER_COMMANDS: "true" (default) or "false". The slash commands are registered with Discord when the bot starts;
// turn it off once they are registered if you manage them another way.
function flag(env, name, fallback) {
  const raw = String(env[name] ?? "").trim().toLowerCase();
  if (raw === "") return fallback;
  if (raw === "true" || raw === "false") return raw === "true";
  throw new SettingsError(`${name} must be true or false`);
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
      `Bot token missing: set ${TOKEN_NAME} in the app's variables to your bot's token from the Discord Developer Portal, then restart the app.`,
    );
  }
  const webhookUrl = String(env.WEBHOOK_URL ?? "").trim().replace(/\/+$/, "");
  if (webhookUrl && !/^https:\/\/[^\s/]+/.test(webhookUrl)) {
    throw new SettingsError("WEBHOOK_URL must be an https:// address, or empty for the gateway");
  }
  const publicKey = String(env.DISCORD_PUBLIC_KEY ?? "").trim().toLowerCase();
  if (publicKey && !/^[0-9a-f]{64}$/.test(publicKey)) {
    throw new SettingsError(
      "DISCORD_PUBLIC_KEY must be 64 hexadecimal characters (your application's Public Key in the Developer Portal), or empty",
    );
  }
  return {
    token,
    registerCommands: flag(env, "REGISTER_COMMANDS", true),
    mode: webhookUrl ? "interactions" : "gateway",
    webhookUrl,
    publicKey,
    port: port(env),
  };
}
