# Discord bot in Node (discord.js)

A small Discord bot built with [discord.js](https://discord.js.org) 14.27.0. It has two slash commands, `/ping`
(answers "Pong!") and `/hello`. It builds from its `Dockerfile` and runs as an unprivileged user.

It needs no website of its own: the bot connects to Discord's gateway itself and stays connected, so it has no
public address and no port.

## What is inside

| Path | What it does |
|---|---|
| `src/bot.js` | The client (the Guilds intent only), the slash commands and their answers, and how they are registered |
| `src/app.js` | How the bot starts: logs in, registers the commands once ready, and stops with a clear message when Discord refuses it |
| `src/settings.js` | Reads the variables; stops with a clear message when the token is missing |
| `src/index.js` | Starts the bot |
| `src/*.test.js` | Tests that need no Discord connection, run with `npm test` |
| `Dockerfile` | Runs the bot (used when it is deployed) |
| `package-lock.json` | The exact package versions; the image installs them with `npm ci` |

## Get a token and invite the bot

In the [Discord Developer Portal](https://discord.com/developers/applications), create an application, open
**Bot** and reset its token to see it. Keep it secret: anyone with the token controls the bot. If it leaks, reset it
there and replace it in the app's variables. To add the bot to a server, use the portal's **OAuth2** page with the
`bot` and `applications.commands` scopes.

The bot asks only for the Guilds intent, which needs no switch in the portal. If you add a privileged intent (such
as Message Content) to the code, switch it on under **Bot** first, or Discord refuses the connection and the bot stops
with a message that says so.

## Variables

`.env.example` lists the names. Set the values in the app's variables, never in the repository.

| Name | Needed | What it is |
|---|---|---|
| `DISCORD_TOKEN` | Yes | The bot's token. Without it the bot stops at once with a message that says so |
| `REGISTER_COMMANDS` | No | `true` (default) registers `/ping` and `/hello` with Discord each time the bot starts; `false` leaves the commands as they are |

The bot never writes the token to its log.

## Run it on your computer

```sh
npm ci
npm test
DISCORD_TOKEN=<your token> npm start
```

New global slash commands can take a moment to appear in Discord. After changing packages, commit the updated
`package-lock.json`: the image installs exactly those versions (`npm ci`).

## Deploy

The app builds with its Dockerfile. It has no address, no port and no health check: it counts as running while its
process runs, and it starts again by itself after a crash, a restart of the server or a redeploy. discord.js
reconnects to Discord by itself after a network break.

## Rules

You are responsible for what your bot does. Follow Discord's own terms and its developer policy, and our acceptable
use policy: no spam, scams, fake investment schemes or pirated content.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own bot, with no notice needed.
