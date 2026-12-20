"""Settings from the environment. REDIS_URL is set when a Redis database is attached to the app.

An optional variable that is unset or empty takes its default, so a name listed in the app's variables without a
value changes nothing. A value that is set but wrong stops the start with the variable's name.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    redis_url: str
    secret_key: str
    redis_timeout_seconds: float


def _text(name: str, default: str) -> str:
    return os.environ.get(name, "").strip() or default


def _positive_number(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = float(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be a number, such as {default:g}") from None
    if not math.isfinite(value) or value <= 0:
        raise RuntimeError(f"{name} must be a number above 0, such as {default:g}")
    return value


def load() -> Settings:
    secret = os.environ.get("SECRET_KEY", "")
    if len(secret) < 16:
        raise RuntimeError("SECRET_KEY must be set to at least 16 characters")
    return Settings(
        redis_url=_text("REDIS_URL", "redis://localhost:6379/0"),
        secret_key=secret,
        redis_timeout_seconds=_positive_number("REDIS_TIMEOUT_SECONDS", 2.0),
    )
