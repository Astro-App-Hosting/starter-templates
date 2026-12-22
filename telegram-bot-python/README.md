# Telegram bot in Python (python-telegram-bot)

A small Telegram bot built with [python-telegram-bot](https://python-telegram-bot.org) 22.8. It answers `/start`
and `/help` and sends any other text back. It builds from its `Dockerfile` and runs as an unprivileged user.

It needs no website of its own. By default it uses **long polling**: the bot asks Telegram for new messages itself,
so it has no public address and no port. When the app has an HTTPS address, it can use a **webhook** instead:
Telegram sends each message to that address.

## What is inside

| Path | What it does |
|---|---|
| `bot/main.py` | The handlers (`/start`, `/help`, echo), the error handler and how the bot starts (polling or webhook) |
| `bot/heartbeat.py` | The heartbeat line the hosting platform reads (see Heartbeat below) |
| `bot/settings.py` | Reads the variables; stops with a clear message when the token is missing or a setting is wrong |
| `tests/` | Tests that need no Telegram connection: `pip install --require-hashes -r requirements-dev.txt && pytest` |
| `requirements.in`, `requirements-dev.in` | The packages you choose, each at one version |
| `requirements.txt`, `requirements-dev.txt` | Every package, including what those need, pinned with its hashes. Made from the `.in` files; do not edit by hand |
| `Dockerfile` | Runs the bot (used when it is deployed) |

## Get a token

Open Telegram, start a chat with [@BotFather](https://t.me/BotFather), send `/newbot` and follow its questions.
It gives you the bot's token. Keep it secret: anyone with the token controls the bot. If it leaks, ask BotFather for
a new one and replace it in the app's variables.

## Variables

`.env.example` lists the names. Set the values in the app's variables, never in the repository.

| Name | Needed | What it is |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Yes | The token BotFather gave you. Without it the bot stops at once with a message that says so |
| `WEBHOOK_URL` | No | Empty: long polling. An `https://` address: webhook mode, with Telegram's requests sent to `<WEBHOOK_URL>/telegram`. Set for you when the app is created with an address of its own |
| `WEBHOOK_SECRET` | With `WEBHOOK_URL` | 1 to 256 letters, digits, `_` or `-`. Telegram sends it with every request so the bot can refuse anyone else's. Generated for you when the app is created from the template |
| `PORT` | No | The port the webhook server listens on (default 8080). Not used with long polling |

An optional variable left empty takes its default. A value that is set but wrong stops the bot with the variable's
name, never its value. The bot never writes the token to its log: python-telegram-bot's own error for a rejected
token quotes it, so the log formatter hides it, and request logging is kept to warnings because each request's
address holds the token.

## Long polling or webhook

- **Long polling** (the default) needs nothing else. Run only one copy of the bot: Telegram refuses a second copy
  that reads the same bot's messages, and the log then shows a conflict.
- **Webhook** needs an HTTPS address that reaches the app on `PORT`. Set `WEBHOOK_URL` and `WEBHOOK_SECRET`; the bot
  registers the webhook with Telegram when it starts. Switching back to long polling is emptying `WEBHOOK_URL`:
  polling removes the webhook when it starts.

## Heartbeat

After each time the bot hears back from Telegram, it writes one line to its output, at most once a minute:
`bot-heartbeat getUpdates` with long polling (each answer to getUpdates, with or without new messages),
`bot-heartbeat update` for an update it handles, and `bot-heartbeat webhook` with a webhook (once it is set, then
each minute while Telegram reports it delivers to it: nothing comes back from Telegram while nobody writes to the bot).
The line holds that one word: never the token or a message.

The hosting platform reads the newest heartbeat in the bot's output, and the bot's page says "Not answering" when
there has been none for a few minutes while the process runs (stuck, or cut off from Telegram). Only the time the line
was written counts. If you take the heartbeat out, the page says "No heartbeat reported" instead, and only the process
state shows.

## Run it on your computer

```sh
python -m venv .venv && . .venv/bin/activate
pip install --require-hashes -r requirements-dev.txt
pytest
TELEGRAM_BOT_TOKEN=<your token> python -m bot.main
```

## Changing a package

Edit `requirements.in` (or `requirements-dev.in` for test tools), then make the pinned files again with
[uv](https://docs.astral.sh/uv/):

```sh
uv pip compile requirements.in --universal --python-version 3.13 --generate-hashes -o requirements.txt
uv pip compile requirements-dev.in --universal --python-version 3.13 --generate-hashes -c requirements.txt -o requirements-dev.txt
```

## Deploy

The app builds with its Dockerfile. With long polling it has no address, no port and no health check: it counts as
running while its process runs (its page also says whether its heartbeat, above, is recent), and it starts again by
itself after a crash, a restart of the server or a redeploy.

## Rules

You are responsible for what your bot does. Follow Telegram's own terms and its rules for bots, and our acceptable
use policy: no spam, scams, fake investment schemes or pirated content.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own bot, with no notice needed.
