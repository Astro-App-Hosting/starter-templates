// How the bot starts: it logs in to Discord's gateway and stays connected (discord.js reconnects by itself).
import { Events, GatewayCloseCodes } from "discord.js";
import { createClient, registerCommands } from "./bot.js";
import { loadSettings, SettingsError, TOKEN_NAME } from "./settings.js";

export const TOKEN_REJECTED =
  `Bot token rejected: Discord did not accept ${TOKEN_NAME}. Reset the token in the Discord Developer Portal ` +
  "(your application, Bot), replace it in the app's variables, then restart the app.";
export const INTENTS_REFUSED =
  "Discord refused the bot's intents: switch on the privileged intents your code asks for in the Developer Portal " +
  "(your application, Bot), or remove them from the code.";

// What an error says, without the token
export function describeError(err, token = "") {
  const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return token ? text.split(token).join("[token hidden]") : text;
}

export async function main(env = process.env, { makeClient = createClient, register = registerCommands } = {}) {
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
  const client = makeClient();
  client.once(Events.ClientReady, async (ready) => {
    console.log(`Logged in as ${ready.user.tag}`);
    if (!settings.registerCommands) return;
    try {
      await register(settings.token, ready.application.id);
      console.log("Slash commands registered");
    } catch (err) {
      console.error(`Could not register the slash commands: ${describeError(err, settings.token)}`);
    }
  });
  // discord.js reconnects by itself, except after a close it cannot recover from (a rejected token, intents that are
  // not switched on): then the bot says why and stops, so the platform shows it as not running
  client.on(Events.ShardDisconnect, (event) => {
    console.error(
      event.code === GatewayCloseCodes.DisallowedIntents
        ? INTENTS_REFUSED
        : event.code === GatewayCloseCodes.AuthenticationFailed
          ? TOKEN_REJECTED
          : `Discord closed the connection (code ${event.code}) and the bot cannot reconnect.`,
    );
    process.exitCode = 1;
    void client.destroy();
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void client.destroy());
  try {
    await client.login(settings.token);
    return 0;
  } catch (err) {
    const code = err?.code;
    console.error(
      code === "TokenInvalid"
        ? TOKEN_REJECTED
        : code === "DisallowedIntents"
          ? INTENTS_REFUSED
          : `The bot stopped: ${describeError(err, settings.token)}`,
    );
    await client.destroy();
    return 1;
  }
}
