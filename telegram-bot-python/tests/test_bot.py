"""The bot without Telegram: settings, the handlers' answers, the mode it starts in and its log lines."""

import asyncio
import logging
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest
from telegram.error import InvalidToken
from telegram.ext import Application, CommandHandler, MessageHandler, TypeHandler
from telegram.request import HTTPXRequest

from bot import main as bot_main
from bot.heartbeat import Heartbeat, watch_webhook, webhook_healthy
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


# ---------------------------------------------------------------- the heartbeat


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def _heartbeat():
    lines, clock = [], Clock()
    return Heartbeat(write=lines.append, clock=clock), lines, clock


def test_the_heartbeat_is_one_fixed_line_at_most_once_a_minute():
    heartbeat, lines, clock = _heartbeat()
    assert heartbeat.beat("getUpdates") and lines == ["bot-heartbeat getUpdates"]
    clock.now += 30
    assert not heartbeat.beat("getUpdates")
    clock.now += 31
    assert heartbeat.beat("update")
    assert lines == ["bot-heartbeat getUpdates", "bot-heartbeat update"]
    assert not any(TOKEN in line for line in lines)


def test_each_answer_to_getupdates_is_a_heartbeat(monkeypatch):
    answers = [(200, b"{}"), (409, b"{}")]

    async def answered(self, *args, **kwargs):
        return answers.pop(0)

    monkeypatch.setattr(HTTPXRequest, "do_request", answered)
    heartbeat, lines, clock = _heartbeat()
    request = bot_main.HeartbeatRequest(heartbeat, connection_pool_size=1)
    asyncio.run(
        request.do_request(f"https://api.telegram.org/bot{TOKEN}/getUpdates", "POST")
    )
    clock.now += 120
    asyncio.run(
        request.do_request(f"https://api.telegram.org/bot{TOKEN}/getUpdates", "POST")
    )
    assert lines == ["bot-heartbeat getUpdates"]  # a refused request is none


def test_the_application_beats_on_getupdates_and_on_every_update():
    heartbeat, lines, _ = _heartbeat()
    application = bot_main.build_application(
        load({"TELEGRAM_BOT_TOKEN": TOKEN}), heartbeat
    )
    assert isinstance(application.bot._request[0], bot_main.HeartbeatRequest)
    first = application.handlers[-1]
    assert len(first) == 1 and isinstance(first[0], TypeHandler)
    asyncio.run(first[0].callback(MagicMock(), MagicMock()))
    assert lines == ["bot-heartbeat update"]
    assert application.post_init is None  # long polling: getUpdates is the heartbeat


@pytest.mark.parametrize(
    ("url", "error_at", "healthy"),
    [
        ("https://bot.example.net/telegram", None, True),
        ("https://bot.example.net/telegram", 1000 - 30, False),
        ("https://bot.example.net/telegram", 1000 - 300, True),
        ("https://elsewhere.example.net/telegram", None, False),
        ("", None, False),
    ],
)
def test_a_webhook_is_healthy_when_it_is_ours_and_telegram_could_deliver(
    url, error_at, healthy
):
    assert (
        webhook_healthy(url, error_at, "https://bot.example.net/telegram", now=1000)
        is healthy
    )


def test_with_a_webhook_the_bot_asks_telegram_about_it_every_minute():
    heartbeat, lines, _ = _heartbeat()
    waits = []

    async def info():
        return MagicMock(url="https://bot.example.net/telegram", last_error_date=None)

    async def sleep(seconds):
        waits.append(seconds)
        if len(waits) == 2:
            raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(
            watch_webhook(
                info, "https://bot.example.net/telegram", heartbeat, sleep=sleep
            )
        )
    assert lines == ["bot-heartbeat webhook"] and waits == [60, 60]


def test_a_failed_webhook_check_only_skips_the_beat():
    heartbeat, lines, _ = _heartbeat()

    waits = []

    async def info():
        raise RuntimeError("network")

    async def sleep(seconds):
        waits.append(seconds)
        if len(waits) == 2:
            raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        asyncio.run(
            watch_webhook(
                info, "https://bot.example.net/telegram", heartbeat, sleep=sleep
            )
        )
    assert lines == [] and len(waits) == 2


def test_webhook_mode_watches_its_webhook_while_it_runs(monkeypatch):
    heartbeat, _, _ = _heartbeat()
    watched = []

    async def watch(get_info, expected_url, beating):
        watched.append((get_info, expected_url, beating))
        await asyncio.sleep(3600)

    monkeypatch.setattr(bot_main, "watch_webhook", watch)
    application = bot_main.build_application(load(WEBHOOK), heartbeat)
    fake = MagicMock()

    async def run():
        await application.post_init(fake)
        await asyncio.sleep(0)
        await application.post_stop(fake)  # cancels the watch

    asyncio.run(run())
    assert watched == [(fake.bot.get_webhook_info, "https://bot.example.net/telegram", heartbeat)]
