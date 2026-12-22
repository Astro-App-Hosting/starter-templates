// How the bot starts: by default it logs in to Discord's gateway and stays connected (discord.js reconnects by
// itself); with WEBHOOK_URL set it answers on its interactions endpoint instead (see settings.js).
import { Events, GatewayCloseCodes, REST, Routes } from "discord.js";
import { createClient, registerCommands } from "./bot.js";
import { createHeartbeat, every } from "./heartbeat.js";
import { createInteractionsServer, INTERACTIONS_PATH } from "./interactions.js";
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

export const PUBLIC_KEY_UNREADABLE =
  "DISCORD_PUBLIC_KEY must be set: Discord gave no Public Key for the application. Copy it from the Developer " +
  "Portal (your application, General Information) into the app's variables.";

// The gateway's heartbeat: discord.js notes on each shard when Discord last acknowledged a heartbeat
// (WebSocketShard.lastPingTimestamp, -1 before the first). true when one is newer than the last time this was asked.
export function gatewayAcknowledged(client, seen) {
  let newer = false;
  for (const shard of client.ws?.shards?.values?.() ?? []) {
    const at = Number(shard?.lastPingTimestamp ?? -1);
    if (at > (seen.get(shard.id) ?? -1)) {
      seen.set(shard.id, at);
      newer = true;
    }
  }
  return newer;
}

// discord.js acknowledges a heartbeat about every 41 seconds: look a little more often than that
export const GATEWAY_CHECK_SECONDS = 15;

// Interactions endpoint mode: reads the application (its id for the commands and, unless DISCORD_PUBLIC_KEY is set,
// its Public Key, "verify_key"), registers the commands and answers on PORT. No gateway connection. Reading the
// application, each interaction answered and reading it again now and then are the heartbeat (heartbeat.js).
export async function runInteractions(
  settings,
  {
    makeRest = () => new REST({ version: "10" }),
    register = registerCommands,
    makeServer = createInteractionsServer,
    beat = createHeartbeat(),
    watch = every,
  } = {},
) {
  const rest = makeRest().setToken(settings.token);
  let application;
  try {
    application = await rest.get(Routes.currentApplication());
    beat("application");
  } catch (err) {
    console.error(
      err?.status === 401 ? TOKEN_REJECTED : `The bot stopped: Discord did not answer: ${describeError(err, settings.token)}`,
    );
    return 1;
  }
  const publicKey = settings.publicKey || String(application?.verify_key ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(publicKey)) {
    console.error(PUBLIC_KEY_UNREADABLE);
    return 1;
  }
  if (settings.registerCommands) {
    try {
      await register(settings.token, application.id, () => rest);
      console.log("Slash commands registered");
    } catch (err) {
      console.error(`Could not register the slash commands: ${describeError(err, settings.token)}`);
    }
  }
  const server = makeServer(publicKey, beat);
  await new Promise((resolve) => server.listen(settings.port, "0.0.0.0", resolve));
  console.log(`Answering Discord interactions on port ${settings.port}`);
  console.log(
    `Interactions endpoint: ${settings.webhookUrl}${INTERACTIONS_PATH} (the Interactions Endpoint URL in the ` +
      "Developer Portal, your application, General Information)",
  );
  // nothing comes from Discord while nobody uses a command: read the application again now and then
  const stopWatch = watch(async () => Boolean(await rest.get(Routes.currentApplication())), beat, "application");
  server.on("close", stopWatch);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  return 0;
}

export async function main(
  env = process.env,
  { makeClient = createClient, register = registerCommands, interactions = runInteractions, beat = createHeartbeat(), watch = every } = {},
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
  if (settings.mode === "interactions") return interactions(settings, { beat, watch });
  const client = makeClient();
  // the heartbeat (heartbeat.js): READY, then each heartbeat Discord acknowledges
  const seen = new Map();
  const stopWatch = watch(async () => gatewayAcknowledged(client, seen), beat, "gateway", { everySeconds: GATEWAY_CHECK_SECONDS });
  client.once(Events.ClientReady, async (ready) => {
    beat("ready");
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
    stopWatch();
    void client.destroy();
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      stopWatch();
      void client.destroy();
    });
  }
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
    stopWatch();
    await client.destroy();
    return 1;
  }
}
