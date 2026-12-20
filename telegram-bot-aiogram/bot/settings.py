"""Settings from the environment.

``TELEGRAM_BOT_TOKEN`` is the token BotFather gave you. With ``WEBHOOK_URL`` empty the bot uses long polling: it asks
Telegram for new messages itself and needs no address of its own. When the app has an HTTPS address, the platform
sets ``WEBHOOK_URL`` to it and the bot switches to webhook mode: Telegram sends each message to that address, with
``WEBHOOK_SECRET`` in a header so the bot can tell Telegram's requests from anyone else's.

An optional variable that is unset or empty takes its default. A value that is set but wrong stops the bot with the
variable's name, never with its value.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass

TOKEN_NAME = "TELEGRAM_BOT_TOKEN"
# Telegram's rule for a webhook's secret token: 1 to 256 characters, letters, digits, "_" and "-" (Bot API
# ``setWebhook`` ``secret_token``, as aiogram's ``Bot.set_webhook`` documents it)
SECRET_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,256}")
DEFAULT_PORT = 8080


class SettingsError(Exception):
    """A setting is missing or wrong. The message names the variable and what to do, never a value."""


@dataclass(frozen=True)
class Settings:
    token: str
    webhook_url: str
    webhook_secret: str
    port: int

    @property
    def mode(self) -> str:
        return "webhook" if self.webhook_url else "polling"


def _port(env) -> int:
    raw = str(env.get("PORT", "")).strip()
    if not raw:
        return DEFAULT_PORT
    if not raw.isdigit() or not 1 <= int(raw) <= 65535:
        raise SettingsError(f"PORT must be a whole number from 1 to 65535, such as {DEFAULT_PORT}")
    return int(raw)


def load(env=None) -> Settings:
    env = os.environ if env is None else env
    token = str(env.get(TOKEN_NAME, "")).strip()
    if not token:
        raise SettingsError(
            f"Bot token missing: set {TOKEN_NAME} in the app's variables to the token BotFather gave you, "
            "then restart the app."
        )
    webhook_url = str(env.get("WEBHOOK_URL", "")).strip().rstrip("/")
    secret = str(env.get("WEBHOOK_SECRET", "")).strip()
    if webhook_url:
        if not webhook_url.startswith("https://"):
            raise SettingsError("WEBHOOK_URL must be an https:// address, or empty for long polling")
        if not SECRET_PATTERN.fullmatch(secret):
            raise SettingsError(
                "WEBHOOK_SECRET must be set with WEBHOOK_URL: 1 to 256 letters, digits, '_' or '-'"
            )
    return Settings(token=token, webhook_url=webhook_url, webhook_secret=secret, port=_port(env))
