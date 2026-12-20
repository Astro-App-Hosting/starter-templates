# React and Node API

A React front end (built with Vite) and a Node API (Express) in one app. The API serves the built front end and
its own routes under `/api` on one address. It builds from its `Dockerfile`, runs as an unprivileged user on port
3000 and answers a health check at `/api/health`.

## What is inside

| Path | What it does |
|---|---|
| `web/` | The React front end; `npm run build` writes it to `dist/` |
| `server/app.js` | The API: `GET /api/health`, `GET /api/notes`, `POST /api/notes`, and the front end for every other page |
| `server/index.js` | Starts the server and stops it cleanly on `SIGTERM` |
| `server/env.js` | Reads optional number variables such as `PORT`: empty means the default |
| `server/*.test.js` | Tests, run with `npm test` |
| `Dockerfile` | Builds the front end and runs the API (used when it is deployed) |
| `package-lock.json` | The exact package versions; the image installs them with `npm ci` |

Notes are kept in memory to keep the example small. Attach a database for anything that must survive a restart.

## Variables

`.env.example` lists the names. Set the values in the app's variables, never in the repository.

| Name | Needed | What it is |
|---|---|---|
| `API_SECRET` | Yes | At least 16 random characters; signs the ids the API hands out. Generated for you when the app is created from the template |
| `VITE_API_URL` | No | Where the front end reaches the API. Empty: the same address. Read at build time, so rebuild after changing it |
| `PORT` | No | The port the server listens on (default 3000; empty means the default) |

## Run it on your computer

```sh
npm ci
API_SECRET=$(openssl rand -hex 32) npm run dev:api   # the API on port 3000
npm run dev                                          # the front end, with /api sent to the API
npm test
```

After changing packages, commit the updated `package-lock.json`: the image installs exactly those versions
(`npm ci`).

## Deploy

The app builds with its Dockerfile and listens on port 3000. The health check path is `/api/health`.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own app, with no notice needed.
