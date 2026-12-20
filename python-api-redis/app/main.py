"""A small API with a Redis cache: a counter, a signed token, and a health check.

Served with ``uvicorn --factory app.main:create_app``, so settings are read when the server starts.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from contextlib import asynccontextmanager

import redis.asyncio as redis
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .settings import load


def create_app(client: redis.Redis | None = None) -> FastAPI:
    settings = load()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.redis = client or redis.from_url(
            settings.redis_url,
            socket_timeout=settings.redis_timeout_seconds,
            socket_connect_timeout=settings.redis_timeout_seconds,
            decode_responses=True,
        )
        yield
        await app.state.redis.aclose()

    app = FastAPI(title="Python API", lifespan=lifespan)

    @app.get("/health")
    async def health(request: Request):
        """200 when Redis answers, 503 when it does not."""
        try:
            await request.app.state.redis.ping()
        except (redis.RedisError, OSError):
            return JSONResponse({"status": "unavailable", "redis": "unreachable"}, status_code=503)
        return {"status": "ok", "redis": "ok"}

    @app.get("/")
    async def index(request: Request):
        hits = await request.app.state.redis.incr("hits")
        return {"message": "It works", "hits": hits}

    @app.post("/tokens")
    async def token():
        """A random id signed with SECRET_KEY, so a client cannot invent one."""
        value = secrets.token_urlsafe(16)
        mac = hmac.new(settings.secret_key.encode(), value.encode(), hashlib.sha256).hexdigest()[:32]
        return {"token": f"{value}.{mac}"}

    return app
