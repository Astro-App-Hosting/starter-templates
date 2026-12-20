// Settings from the environment. DISCORD_TOKEN is the bot's token from the Discord Developer Portal (your
// application, Bot). The bot connects to Discord itself, so it needs no address or port of its own.
//
// A value that is wrong stops the bot with the variable's name, never with its value.

export const TOKEN_NAME = "DISCORD_TOKEN";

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

export function loadSettings(env = process.env) {
  const token = String(env[TOKEN_NAME] ?? "").trim();
  if (!token) {
    throw new SettingsError(
      `Bot token missing: set ${TOKEN_NAME} in the app's variables to your bot's token from the Discord Developer Portal, then restart the app.`,
    );
  }
  return { token, registerCommands: flag(env, "REGISTER_COMMANDS", true) };
}
