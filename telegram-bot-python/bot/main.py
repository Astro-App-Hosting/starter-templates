"""A small Telegram bot with python-telegram-bot: it answers /start and /help and repeats any other text.

Run with ``python -m bot.main``. Long polling by default; webhook mode when ``WEBHOOK_URL`` is set (see
``bot/settings.py`` and the README). Change the handlers below to make it your own.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
from http import HTTPStatus

from telegram import Update
from telegram.error import InvalidToken
from telegram.ext import (
    Application,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    TypeHandler,
    filters,
)
from telegram.request import HTTPXRequest

from .heartbeat import Heartbeat, watch_webhook
from .settings import TOKEN_NAME, Settings, SettingsError, load

logger = logging.getLogger("bot")

# Telegram sends webhook requests to ``<WEBHOOK_URL>/telegram``
WEBHOOK_PATH = "telegram"

HELP_TEXT = "Send me any text and I will send it back. Commands: /start, /help."


class HideToken(logging.Formatter):
    """Takes the bot token out of every log line, tracebacks included: python-telegram-bot's own message for a
    rejected token quotes it, and the app's logs are read by people."""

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
    # httpx logs every request at INFO, and each request's address holds the token (python-telegram-bot's examples
    # raise it to WARNING for the same reason)
    logging.getLogger("httpx").setLevel(logging.WARNING)


def start_text(first_name: str | None) -> str:
    return f"Hello, {first_name}! {HELP_TEXT}" if first_name else f"Hello! {HELP_TEXT}"


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    await update.message.reply_text(start_text(user.first_name if user else None))


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text(HELP_TEXT)


async def echo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text(update.message.text)


async def on_error(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.error("Error while handling an update", exc_info=context.error)


class HeartbeatRequest(HTTPXRequest):
    """The connection long polling asks Telegram for updates on: each answer Telegram gives (a getUpdates that
    succeeded, with or without new messages) is a heartbeat (see ``bot/heartbeat.py``)."""

    def __init__(self, heartbeat: Heartbeat, **kwargs):
        super().__init__(**kwargs)
        self.heartbeat = heartbeat

    async def do_request(self, *args, **kwargs) -> tuple[int, bytes]:
        code, payload = await super().do_request(*args, **kwargs)
        if code == HTTPStatus.OK:
            self.heartbeat.beat("getUpdates")
        return code, payload


def build_application(settings: Settings, heartbeat: Heartbeat | None = None) -> Application:
    heartbeat = heartbeat or Heartbeat()
    builder = Application.builder().token(settings.token)
    # the getUpdates connection, as python-telegram-bot makes it by default (one connection), with the heartbeat
    builder.get_updates_request(HeartbeatRequest(heartbeat, connection_pool_size=1))
    if settings.mode == "webhook":
        watch: dict[str, asyncio.Task] = {}

        async def watch_start(application: Application) -> None:
            watch["task"] = asyncio.create_task(
                watch_webhook(
                    application.bot.get_webhook_info,
                    f"{settings.webhook_url}/{WEBHOOK_PATH}",
                    heartbeat,
                )
            )

        async def watch_stop(application: Application) -> None:
            task = watch.pop("task", None)
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

        builder.post_init(watch_start).post_stop(watch_stop)
    application = builder.build()

    async def beat_on_update(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
        heartbeat.beat("update")  # an update came in (by webhook or polling); the handlers below answer it

    application.add_handler(TypeHandler(Update, beat_on_update), group=-1)
    application.add_handler(CommandHandler("start", start))
    application.add_handler(CommandHandler("help", help_command))
    application.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, echo))
    application.add_error_handler(on_error)
    return application


def run(application: Application, settings: Settings) -> None:
    if settings.mode == "webhook":
        logger.info("Starting in webhook mode on port %s", settings.port)
        application.run_webhook(
            listen="0.0.0.0",
            port=settings.port,
            url_path=WEBHOOK_PATH,
            webhook_url=f"{settings.webhook_url}/{WEBHOOK_PATH}",
            secret_token=settings.webhook_secret,
            allowed_updates=Update.ALL_TYPES,
        )
    else:
        # start_polling removes a webhook set earlier, so switching back from webhook mode needs nothing else
        logger.info("Starting with long polling")
        application.run_polling(allowed_updates=Update.ALL_TYPES)


def main(env=None) -> int:
    try:
        settings = load(env)
    except SettingsError as exc:
        configure_logging()
        logger.error("%s", exc)
        return 1
    configure_logging(settings.token)
    try:
        run(build_application(settings), settings)
    except InvalidToken:
        logger.error(
            "Bot token rejected: Telegram did not accept %s. Copy the token from BotFather again, replace it in "
            "the app's variables, then restart the app.",
            TOKEN_NAME,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
