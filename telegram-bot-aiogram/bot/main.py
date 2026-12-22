"""A small Telegram bot with aiogram: it answers /start and /help and repeats any other text.

Run with ``python -m bot.main``. Long polling by default; webhook mode when ``WEBHOOK_URL`` is set (see
``bot/settings.py`` and the README). Change the handlers below to make it your own.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import sys

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.session.middlewares.base import BaseRequestMiddleware
from aiogram.exceptions import TelegramUnauthorizedError
from aiogram.filters import Command, CommandStart
from aiogram.methods import GetUpdates
from aiogram.types import Message
from aiogram.utils.token import TokenValidationError
from aiogram.webhook.aiohttp_server import SimpleRequestHandler, setup_application
from aiohttp import web

from .heartbeat import Heartbeat, watch_webhook
from .settings import TOKEN_NAME, Settings, SettingsError, load

logger = logging.getLogger("bot")

# Telegram sends webhook requests to ``<WEBHOOK_URL>/telegram``
WEBHOOK_PATH = "/telegram"

HELP_TEXT = "Send me any text and I will send it back. Commands: /start, /help."

TOKEN_REJECTED = (
    "Bot token rejected: Telegram did not accept %s. Copy the token from BotFather again, replace it in the app's "
    "variables, then restart the app."
)


class HideToken(logging.Formatter):
    """Takes the bot token out of every log line, tracebacks included: the app's logs are read by people."""

    def __init__(self, token: str, fmt: str):
        super().__init__(fmt)
        self.token = token

    def format(self, record: logging.LogRecord) -> str:
        text = super().format(record)
        return text.replace(self.token, "[token hidden]") if self.token else text


def configure_logging(token: str = "") -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(HideToken(token, "%(asctime)s %(levelname)s %(name)s: %(message)s"))
    logging.basicConfig(level=logging.INFO, handlers=[handler])


def start_text(first_name: str | None) -> str:
    return f"Hello, {first_name}! {HELP_TEXT}" if first_name else f"Hello! {HELP_TEXT}"


async def start(message: Message) -> None:
    await message.answer(start_text(message.from_user.first_name if message.from_user else None))


async def help_command(message: Message) -> None:
    await message.answer(HELP_TEXT)


async def echo(message: Message) -> None:
    await message.answer(message.text)


class HeartbeatMiddleware(BaseRequestMiddleware):
    """Each answer Telegram gives to long polling's getUpdates (with or without new messages) is a heartbeat (see
    ``bot/heartbeat.py``). aiogram raises on a refused request, so only an answer gets this far."""

    def __init__(self, heartbeat: Heartbeat):
        self.heartbeat = heartbeat

    async def __call__(self, make_request, bot, method):
        response = await make_request(bot, method)
        if isinstance(method, GetUpdates) and response.ok:
            self.heartbeat.beat("getUpdates")
        return response


def beat_on_update(heartbeat: Heartbeat):
    """An update came in (by webhook or polling): a heartbeat, then the handlers answer it."""

    async def middleware(handler, event, data):
        heartbeat.beat("update")
        return await handler(event, data)

    return middleware


def build_dispatcher(heartbeat: Heartbeat | None = None) -> Dispatcher:
    """A new dispatcher with the bot's handlers (a router is attached to one dispatcher only)."""
    router = Router()
    router.message.register(start, CommandStart())
    router.message.register(help_command, Command("help"))
    router.message.register(echo, F.text)
    dispatcher = Dispatcher()
    if heartbeat is not None:
        dispatcher.update.outer_middleware(beat_on_update(heartbeat))
    dispatcher.include_router(router)
    return dispatcher


async def run_polling(bot: Bot, dispatcher: Dispatcher) -> None:
    # aiogram's polling does not remove a webhook set earlier, and Telegram refuses polling while one is set
    await bot.delete_webhook()
    logger.info("Starting with long polling")
    await dispatcher.start_polling(bot)


def run_webhook(
    bot: Bot, dispatcher: Dispatcher, settings: Settings, heartbeat: Heartbeat | None = None
) -> None:
    heartbeat = heartbeat or Heartbeat()
    url = f"{settings.webhook_url}{WEBHOOK_PATH}"
    watch: dict[str, asyncio.Task] = {}

    async def on_startup(bot: Bot) -> None:
        await bot.set_webhook(url, secret_token=settings.webhook_secret)
        heartbeat.beat("webhook")
        # nothing comes back from Telegram while nobody writes to the bot: ask about the webhook now and then
        watch["task"] = asyncio.create_task(watch_webhook(bot.get_webhook_info, url, heartbeat))

    async def on_shutdown(bot: Bot) -> None:
        task = watch.pop("task", None)
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    dispatcher.startup.register(on_startup)
    dispatcher.shutdown.register(on_shutdown)
    app = web.Application()
    SimpleRequestHandler(dispatcher=dispatcher, bot=bot, secret_token=settings.webhook_secret).register(
        app, path=WEBHOOK_PATH
    )
    setup_application(app, dispatcher, bot=bot)
    logger.info("Starting in webhook mode on port %s", settings.port)
    web.run_app(app, host="0.0.0.0", port=settings.port, print=None)


def main(env=None) -> int:
    try:
        settings = load(env)
    except SettingsError as exc:
        configure_logging()
        logger.error("%s", exc)
        return 1
    configure_logging(settings.token)
    try:
        heartbeat = Heartbeat()
        bot = Bot(token=settings.token)
        bot.session.middleware(HeartbeatMiddleware(heartbeat))
        dispatcher = build_dispatcher(heartbeat)
        if settings.mode == "webhook":
            run_webhook(bot, dispatcher, settings, heartbeat)
        else:
            asyncio.run(run_polling(bot, dispatcher))
    except (TokenValidationError, TelegramUnauthorizedError):
        logger.error(TOKEN_REJECTED, TOKEN_NAME)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
