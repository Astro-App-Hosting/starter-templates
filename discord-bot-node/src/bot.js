// A small Discord bot with discord.js: the slash commands /ping and /hello. Change the commands and their answers to
// make it your own. It asks only for the Guilds intent, which needs no switch in the Developer Portal.
import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";

export const COMMANDS = [
  { name: "ping", description: "Replies with Pong!" },
  { name: "hello", description: "Says hello to you" },
];

export function answer(commandName, username) {
  if (commandName === "ping") return "Pong!";
  if (commandName === "hello") return `Hello, ${username}!`;
  return null;
}

export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return;
  const text = answer(interaction.commandName, interaction.user?.username ?? "there");
  if (text) await interaction.reply(text);
}

export function createClient() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction).catch((err) => console.error(`Could not answer a command: ${err?.message ?? err}`));
  });
  return client;
}

// The application's global slash commands, as discord.js's own example registers them
export async function registerCommands(token, applicationId, makeRest = () => new REST({ version: "10" })) {
  const rest = makeRest().setToken(token);
  await rest.put(Routes.applicationCommands(applicationId), { body: COMMANDS });
}
