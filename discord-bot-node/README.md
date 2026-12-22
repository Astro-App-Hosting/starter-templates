# Discord bot in Node (discord.js)

A small Discord bot built with [discord.js](https://discord.js.org) 14.27.0. It has two slash commands, `/ping`
(answers "Pong!") and `/hello`. It builds from its `Dockerfile` and runs as an unprivileged user.

By default it needs no website of its own: the bot connects to Discord's gateway itself and stays connected, so it
has no public address and no port. It can instead answer the commands on an **interactions endpoint**, an HTTPS
address Discord sends each command to (see below).

## What is inside

| Path | What it does |
|---|---|
| `src/bot.js` | The client (the Guilds intent only), the slash commands and their answers, and how they are registered |
| `src/app.js` | How the bot starts: logs in, registers the commands once ready, and stops with a clear message when Discord refuses it |
| `src/interactions.js` | The interactions endpoint: checks each request's signature, answers PING and the commands |
| `src/heartbeat.js` | The heartbeat line the hosting platform reads (see Heartbeat below) |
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
| `WEBHOOK_URL` | No | The app's `https://` address. Set: the bot answers on its interactions endpoint, `<WEBHOOK_URL>/interactions`. Empty (default): the gateway |
| `DISCORD_PUBLIC_KEY` | No | Your application's **Public Key** (General Information), used to check each request to the endpoint. Empty: the bot reads it from Discord when it starts. It is not a secret |
| `PORT` | No | The port the endpoint listens on, `8080` by default |

The bot never writes the token, or a request's body, to its log.

## The interactions endpoint

With `WEBHOOK_URL` set the bot opens no gateway connection. When it starts it reads its application from Discord
(`GET /applications/@me` with its token: the id, to register the commands, and the Public Key), then listens on
`PORT` and prints the endpoint's address. Once it runs, paste that address, `<WEBHOOK_URL>/interactions`, as the
**Interactions Endpoint URL** on your application's **General Information** page in the Developer Portal and save:
Discord then sends a test request to it, and from then on sends the commands there instead of through the gateway.

Every request is checked: its `X-Signature-Ed25519` header must be an Ed25519 signature, made with the application's
key, of the `X-Signature-Timestamp` header followed by the raw body. The check uses Node's own `crypto`, with no
other package. A request without a valid signature gets `401`, which Discord also tests before it saves the
address. A signed request whose `X-Signature-Timestamp` is more than five minutes from the server's clock also gets
`401`, so a recorded request cannot be sent again later (keep the server's clock right; Discord names no window, so
five minutes, `MAX_CLOCK_SKEW_SECONDS`, is this template's choice). A request over 256 KB gets `413` at once and its
connection is closed, the rest unread. `PING` (type 1) is answered with `PONG` (type 1), and `/ping` and `/hello`
with a message (type 4).

To go back to the gateway, empty `WEBHOOK_URL` and **remove the Interactions Endpoint URL in the Developer Portal**:
while it is set, Discord keeps sending the commands to that address.

## Heartbeat

After each time the bot hears back from Discord, it writes one line to its output, at most once a minute:
`bot-heartbeat ready` when the gateway connection is ready, `bot-heartbeat gateway` when Discord acknowledges the
connection's heartbeat (about every 41 seconds), and with the interactions endpoint `bot-heartbeat application` (its
application read at start, then each minute: nothing comes from Discord while nobody uses a command) and
`bot-heartbeat interaction` for each interaction it answers. The line holds that one word: never the token or a
message.

The hosting platform reads the newest heartbeat in the bot's output, and the bot's page says "Not answering" when
there has been none for a few minutes while the process runs (stuck, or cut off from Discord). Only the time the line
was written counts. If you take the heartbeat out, the page says "No heartbeat reported" instead, and only the process
state shows.

## Run it on your computer

```sh
npm ci
npm test
DISCORD_TOKEN=<your token> npm start
```

New global slash commands can take a moment to appear in Discord. After changing packages, commit the updated
`package-lock.json`: the image installs exactly those versions (`npm ci`).

## Deploy

The app builds with its Dockerfile. With the gateway it has no address, no port and no health check: it counts as
running while its process runs (its page also says whether its heartbeat, above, is recent), and it starts again by
itself after a crash, a restart of the server or a redeploy. discord.js reconnects to Discord by itself after a
network break. With the interactions endpoint the app has its HTTPS address and `WEBHOOK_URL` is filled in with it;
the bot's page shows the endpoint to paste. You can switch between the two on the bot's page at any time.

## Rules

You are responsible for what your bot does. Follow Discord's own terms and its developer policy, and our acceptable
use policy: no spam, scams, fake investment schemes or pirated content.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own bot, with no notice needed.
