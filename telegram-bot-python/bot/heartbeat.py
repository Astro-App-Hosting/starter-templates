"""The bot's heartbeat: a line ``bot-heartbeat <what>`` in its output, at most once a minute, each time the bot has
just heard back from Telegram (a successful getUpdates with long polling; a handled update or a healthy webhook with
a webhook).

The hosting platform reads the newest heartbeat line in the bot's output to tell whether the bot is still answering,
not only whether its process runs: the bot's page says "Not answering" when there has been none for a few minutes
while the process runs. Only the time the line was written counts. The line holds one fixed word, never the token, a
message or anything a user sent. Remove the calls to ``beat`` and the page says "No heartbeat reported" instead.
"""

from __future__ import annotations

import asyncio
import contextlib
import sys
import time
from collections.abc import Awaitable, Callable
from datetime import datetime

PREFIX = "bot-heartbeat"
# at most one line this often: enough for the platform to see the bot answering, little enough not to fill the log
EVERY_SECONDS = 60


def _write(line: str) -> None:
    sys.stdout.write(f"{line}\n")
    sys.stdout.flush()


class Heartbeat:
    """Writes ``bot-heartbeat <what>`` on a line of its own, at most once every ``every_seconds``."""

    def __init__(
        self,
        every_seconds: float = EVERY_SECONDS,
        write: Callable[[str], None] = _write,
        clock: Callable[[], float] = time.monotonic,
    ):
        self.every_seconds = every_seconds
        self.write = write
        self.clock = clock
        self._last: float | None = None

    def beat(self, what: str) -> bool:
        now = self.clock()
        if self._last is not None and now - self._last < self.every_seconds:
            return False
        self._last = now
        self.write(f"{PREFIX} {what}")
        return True


def webhook_healthy(
    url: str,
    last_error_date,
    expected_url: str,
    *,
    now: float,
    every_seconds: float = EVERY_SECONDS,
) -> bool:
    """What Telegram's getWebhookInfo says: the webhook is ours and Telegram could deliver to it lately (no delivery
    error in the last ``every_seconds``). ``last_error_date`` is a datetime or Unix time, or empty."""
    if not url or url != expected_url:
        return False
    if not last_error_date:
        return True
    when = last_error_date.timestamp() if isinstance(last_error_date, datetime) else float(last_error_date)
    return now - when > every_seconds


async def watch_webhook(
    get_info: Callable[[], Awaitable],
    expected_url: str,
    heartbeat: Heartbeat,
    *,
    every_seconds: float = EVERY_SECONDS,
    sleep: Callable[[float], Awaitable] = asyncio.sleep,
    clock: Callable[[], float] = time.time,
) -> None:
    """With a webhook nothing comes back from Telegram while nobody writes to the bot, so every ``every_seconds``
    (the first time once the webhook has been set at start) the bot asks Telegram about its webhook and beats when
    it is healthy. A failed check only skips that beat."""
    while True:
        await sleep(every_seconds)
        with contextlib.suppress(Exception):
            info = await get_info()
            if webhook_healthy(
                getattr(info, "url", ""),
                getattr(info, "last_error_date", None),
                expected_url,
                now=clock(),
                every_seconds=every_seconds,
            ):
                heartbeat.beat("webhook")
