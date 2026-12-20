"""The bot without Telegram: settings, the handlers' answers, the mode it starts in and its log lines."""

import asyncio
import logging
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.error import InvalidToken
from telegram.ext import Application, CommandHandler, MessageHandler

from bot import main as bot_main
from bot.settings import SettingsError, load

TOKEN = "123456:test-token-not-real"
WEBHOOK = {"TELEGRAM_BOT_TOKEN": TOKEN, "WEBHOOK_URL": "https://bot.example.net/", "WEBHOOK_SECRET": "s3cr3t_-x"}


# ---------------------------------------------------------------- settings


def test_long_polling_without_an_address():
    settings = load({"TELEGRAM_BOT_TOKEN": f" {TOKEN} "})
    assert settings.token == TOKEN and settings.mode == "polling" and settings.port == 8080


def test_webhook_mode_with_an_address():
    settings = load({**WEBHOOK, "PORT": "3000"})
    assert settings.mode == "webhook" and settings.webhook_url == "https://bot.example.net"
    assert settings.port == 3000 and settings.webhook_secret == "s3cr3t_-x"


@pytest.mark.parametrize("env", [{}, {"TELEGRAM_BOT_TOKEN": ""}, {"TELEGRAM_BOT_TOKEN": "   "}])
def test_a_missing_token_names_the_variable(env):
    with pytest.raises(SettingsError, match="TELEGRAM_BOT_TOKEN"):
        load(env)


@pytest.mark.parametrize(
    ("change", "name"),
    [
        ({"WEBHOOK_URL": "http://bot.example.net"}, "WEBHOOK_URL"),
        ({"WEBHOOK_SECRET": ""}, "WEBHOOK_SECRET"),
        ({"WEBHOOK_SECRET": "has space"}, "WEBHOOK_SECRET"),
        ({"WEBHOOK_SECRET": "x" * 257}, "WEBHOOK_SECRET"),
        ({"PORT": "http"}, "PORT"),
        ({"PORT": "70000"}, "PORT"),
    ],
)
def test_wrong_webhook_settings_name_the_variable_never_the_value(change, name):
    with pytest.raises(SettingsError, match=name) as caught:
        load({**WEBHOOK, **change})
    assert TOKEN not in str(caught.value)


# ---------------------------------------------------------------- handlers


def _update(text="hi", first_name="Ada"):
    update = MagicMock()
    update.message.text = text
    update.message.reply_text = AsyncMock()
    update.effective_user.first_name = first_name
    return update


def test_start_greets_by_name():
    update = _update()
    asyncio.run(bot_main.start(update, MagicMock()))
    update.message.reply_text.assert_awaited_once()
    assert update.message.reply_text.await_args.args[0].startswith("Hello, Ada!")
    assert bot_main.start_text(None).startswith("Hello! ")


def test_help_and_echo():
    update = _update("ping")
    asyncio.run(bot_main.help_command(update, MagicMock()))
    asyncio.run(bot_main.echo(update, MagicMock()))
    texts = [call.args[0] for call in update.message.reply_text.await_args_list]
    assert texts == [bot_main.HELP_TEXT, "ping"]


def test_the_application_has_its_handlers():
    application = bot_main.build_application(load({"TELEGRAM_BOT_TOKEN": TOKEN}))
    handlers = application.handlers[0]
    commands = sorted(c for h in handlers if isinstance(h, CommandHandler) for c in h.commands)
    assert commands == ["help", "start"]
    assert any(isinstance(h, MessageHandler) for h in handlers)
    assert application.error_handlers


# ---------------------------------------------------------------- how it starts


@pytest.fixture
def started(monkeypatch):
    calls = []
    monkeypatch.setattr(Application, "run_polling", lambda self, **kw: calls.append(("polling", kw)))
    monkeypatch.setattr(Application, "run_webhook", lambda self, **kw: calls.append(("webhook", kw)))
    return calls


def test_polling_by_default(started):
    assert bot_main.main({"TELEGRAM_BOT_TOKEN": TOKEN}) == 0
    assert [mode for mode, _ in started] == ["polling"]


def test_webhook_on_the_platforms_address(started):
    assert bot_main.main({**WEBHOOK, "PORT": "3000"}) == 0
    mode, kwargs = started[0]
    assert mode == "webhook"
    assert kwargs["listen"] == "0.0.0.0" and kwargs["port"] == 3000 and kwargs["url_path"] == "telegram"
    assert kwargs["webhook_url"] == "https://bot.example.net/telegram"
    assert kwargs["secret_token"] == "s3cr3t_-x"


def test_a_missing_token_stops_with_a_clear_message(started, caplog):
    with caplog.at_level(logging.ERROR, logger="bot"):
        assert bot_main.main({}) == 1
    assert not started
    assert "Bot token missing: set TELEGRAM_BOT_TOKEN" in caplog.text


def test_a_rejected_token_stops_with_a_clear_message(monkeypatch, caplog):
    def rejected(self, **kwargs):
        raise InvalidToken(f"The token `{TOKEN}` was rejected by the server.")

    monkeypatch.setattr(Application, "run_polling", rejected)
    with caplog.at_level(logging.ERROR, logger="bot"):
        assert bot_main.main({"TELEGRAM_BOT_TOKEN": TOKEN}) == 1
    assert "Bot token rejected" in caplog.text and TOKEN not in caplog.text


def test_log_lines_never_show_the_token():
    formatter = bot_main.HideToken(TOKEN, "%(message)s")
    try:
        raise InvalidToken(f"The token `{TOKEN}` was rejected by the server.")
    except InvalidToken:
        record = logging.LogRecord("telegram", logging.ERROR, __file__, 1, "token %s", (TOKEN,), sys.exc_info())
    text = formatter.format(record)
    assert TOKEN not in text and "[token hidden]" in text
    bot_main.configure_logging(TOKEN)
    assert logging.getLogger("httpx").level == logging.WARNING
