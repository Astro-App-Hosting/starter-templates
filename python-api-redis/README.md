# Python API and Redis

A small Python API (FastAPI, served by Uvicorn) with a Redis cache. It builds from its `Dockerfile`, runs as an
unprivileged user on port 8000 and answers a health check at `/health`.

## What is inside

| Path | What it does |
|---|---|
| `app/main.py` | `GET /` counts visits in Redis, `POST /tokens` returns a signed token, `GET /health` checks Redis |
| `app/settings.py` | Reads the variables and refuses to start without `SECRET_KEY` |
| `tests/` | Tests against a fake Redis: `pip install --require-hashes -r requirements-dev.txt && pytest` |
| `requirements.in`, `requirements-dev.in` | The packages you choose, each at one version |
| `requirements.txt`, `requirements-dev.txt` | Every package, including what those need, pinned with its hashes. Made from the `.in` files; do not edit by hand |
| `Dockerfile` | Runs the API (used when it is deployed) |
| `compose.dev.yaml` | Runs the API and Redis on your computer (local development only, never deployed) |

The interactive API page is at `/docs`.

## Changing a package

Edit `requirements.in` (or `requirements-dev.in` for test tools), then make the pinned files again with
[uv](https://docs.astral.sh/uv/):

```sh
uv pip compile requirements.in --universal --python-version 3.13 --generate-hashes -o requirements.txt
uv pip compile requirements-dev.in --universal --python-version 3.13 --generate-hashes -c requirements.txt -o requirements-dev.txt
```

The image installs with `pip install --require-hashes`, so a package that is not in `requirements.txt`, or whose
download does not match its hash, stops the build.

## Variables

`.env.example` lists the names. Set the values in the app's variables, never in the repository.

| Name | Needed | What it is |
|---|---|---|
| `REDIS_URL` | Yes | Redis connection string. Set for you when a Redis database is attached to the app |
| `SECRET_KEY` | Yes | At least 16 random characters; signs tokens. Generated for you when the app is created from the template |
| `REDIS_TIMEOUT_SECONDS` | No | How long one Redis call may take, in seconds (default 2) |
| `PORT` | No | The port the server listens on (default 8000) |
| `FORWARDED_ALLOW_IPS` | No | The addresses or networks (comma-separated, such as `10.0.1.0/24`) whose `X-Forwarded-For` and `X-Forwarded-Proto` headers are believed (default `127.0.0.1`: none from outside the container) |

An optional variable left empty takes its default. A value that is set but wrong stops the API with the
variable's name.

## Run it on your computer

```sh
SECRET_KEY=$(openssl rand -hex 32) docker compose -f compose.dev.yaml up --build
```

`compose.dev.yaml` is for your computer only and is never used to deploy. It is deliberately not named
`compose.yaml`, so the app is always deployed from its `Dockerfile`.

Or without Docker, with a Redis of your own:

```sh
python -m venv .venv && . .venv/bin/activate
pip install --require-hashes -r requirements-dev.txt
pytest
SECRET_KEY=$(openssl rand -hex 32) uvicorn --factory app.main:create_app --reload
```

## Deploy

The app builds with its Dockerfile and listens on port 8000. Attach a Redis database so `REDIS_URL` is set, then
deploy. The health check path is `/health`.

### Client addresses behind the proxy

HTTPS ends at the platform's proxy, which tells the app the visitor's address and scheme in `X-Forwarded-For` and
`X-Forwarded-Proto`. Uvicorn believes those headers only from the addresses in `FORWARDED_ALLOW_IPS`. The default,
`127.0.0.1`, believes no one outside the container, so the app sees the proxy's address and `http`. To see the
visitor's address, set `FORWARDED_ALLOW_IPS` to the network the proxy reaches the app from (the Docker network of
the server's proxy, such as `10.0.1.0/24`; ask support if you do not know it). Do not set it to `*`: anyone who can
reach the container could then send any address and scheme they like.

## Licence

MIT No Attribution (`LICENSE`): copy it, change it and use it in your own app, with no notice needed.
