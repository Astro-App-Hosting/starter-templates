# Starter templates

Small apps and bots to start from. Each top-level folder is a complete, self-contained app: its own `Dockerfile`,
`README.md`, `.env.example`, tests and `LICENSE`. Nothing is shared between folders, so you can copy one folder on
its own and build it.

| Folder | What it is | Port | Health check |
|---|---|---|---|
| [`nextjs-postgres/`](nextjs-postgres/) | A Next.js app with a PostgreSQL database (`DATABASE_URL`) | 3000 | `/api/health` |
| [`react-node-api/`](react-node-api/) | A React front end served by a Node API (Express) | 3000 | `/api/health` |
| [`python-api-redis/`](python-api-redis/) | A Python API (FastAPI) with a Redis cache (`REDIS_URL`) | 8000 | `/health` |
| [`telegram-bot-python/`](telegram-bot-python/) | A Telegram bot in Python (python-telegram-bot) | None with long polling; 8080 for a webhook | None |
| [`telegram-bot-aiogram/`](telegram-bot-aiogram/) | A Telegram bot in Python (aiogram) | None with long polling; 8080 for a webhook | None |
| [`telegram-bot-grammy/`](telegram-bot-grammy/) | A Telegram bot in Node (grammY) | None with long polling; 8080 for a webhook | None |
| [`discord-bot-node/`](discord-bot-node/) | A Discord bot in Node (discord.js) with slash commands | None | None |

The bots need no website of their own: they count as running while their process runs. Each bot's `README.md` says
where to get its token, which goes in the app's variables, never in the repository.

## Deploy one

Point the build at this repository with the folder as its base directory (for example `/nextjs-postgres`). The
folder's `Dockerfile` builds the app. Each folder's `README.md` lists the variables it reads and how to run it on
your computer.

`compose.dev.yaml` in a folder is for local development only and is never used to deploy.

## Licence

MIT No Attribution (`LICENSE`, the same in every folder): copy it, change it and use it in your own app, with no
notice needed.
