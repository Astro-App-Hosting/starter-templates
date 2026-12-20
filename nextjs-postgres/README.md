# Next.js and PostgreSQL

A small Next.js app that stores data in PostgreSQL. It builds from its `Dockerfile` (Next.js standalone output),
runs as an unprivileged user on port 3000 and answers a health check at `/api/health`.

## What is inside

| Path | What it does |
|---|---|
| `app/page.js` | The home page, with a button that records a visit |
| `app/api/visits/route.js` | `POST` adds a visit and returns the total; sets a signed visitor cookie |
| `app/api/health/route.js` | `GET` answers `200` when the database answers, `503` when it does not |
| `lib/db.js` | One connection pool per process, from `DATABASE_URL` |
| `lib/session.js` | Signs and checks small values with `SESSION_SECRET` |
| `lib/env.mjs` | Reads optional number variables: empty means the default; tests in `lib/env.test.mjs` (`npm test`) |
| `scripts/migrate.mjs` | Creates the example table ahead of the first request |
| `Dockerfile` | Builds and runs the app (used when it is deployed) |
| `package-lock.json` | The exact package versions; the image installs them with `npm ci` |
| `compose.dev.yaml` | Runs the app and a database on your computer (local development only, never deployed) |

## Variables

`.env.example` lists the names. Set the values in the app's variables, never in the repository.

| Name | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string. Set for you when a database is attached to the app |
| `SESSION_SECRET` | Yes | At least 16 random characters; signs cookies. Generated for you when the app is created from the template |
| `NEXT_PUBLIC_SITE_URL` | No | The public address, shown on the home page. Read at build time, so rebuild after changing it |
| `DATABASE_POOL_SIZE` | No | Connections per process (default 5; empty means the default) |

## Run it on your computer

```sh
SESSION_SECRET=$(openssl rand -hex 32) docker compose -f compose.dev.yaml up --build
```

Open `http://localhost:3000`. Or run `npm ci && npm run dev` against a database of your own with `DATABASE_URL`
set, and `npm test` for the tests.

`compose.dev.yaml` is for your computer only: its database password is a fixed local one and it is never used to
deploy. It is deliberately not named `compose.yaml`, so the app is always deployed from its `Dockerfile`.

After changing packages, commit the updated `package-lock.json`: the image installs exactly those versions
(`npm ci`).

## Deploy

The app builds with its Dockerfile and listens on port 3000. Attach a PostgreSQL database so `DATABASE_URL` is
set, then deploy. The health check path is `/api/health`.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own app, with no notice needed.
