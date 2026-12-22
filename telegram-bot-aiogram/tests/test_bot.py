"""The bot without Telegram: settings, the handlers' answers, the mode it starts in and its log lines."""

import asyncio
import logging
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest
from aiogram import Bot, Dispatcher
from aiogram.exceptions import TelegramUnauthorizedError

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
    assert settings.port == 3000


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
        ({"PORT": "0"}, "PORT"),
    ],
)
def test_wrong_webhook_settings_name_the_variable_never_the_value(change, name):
    with pytest.raises(SettingsError, match=name) as caught:
        load({**WEBHOOK, **change})
    assert TOKEN not in str(caught.value)


# ---------------------------------------------------------------- handlers


def _message(text="hi", first_name="Ada"):
    message = MagicMock()
    message.text = text
    message.from_user.first_name = first_name
    message.answer = AsyncMock()
    return message


def test_start_help_and_echo():
    message = _message("ping")
    for handler in (bot_main.start, bot_main.help_command, bot_main.echo):
        asyncio.run(handler(message))
    texts = [call.args[0] for call in message.answer.await_args_list]
    assert texts[0].startswith("Hello, Ada!") and texts[1:] == [bot_main.HELP_TEXT, "ping"]
    assert bot_main.start_text(None).startswith("Hello! ")


def test_each_dispatcher_has_the_handlers():
    first, second = bot_main.build_dispatcher(), bot_main.build_dispatcher()  # a router per dispatcher
    for dispatcher in (first, second):
        callbacks = [h.callback for r in dispatcher.sub_routers for h in r.message.handlers]
        assert callbacks == [bot_main.start, bot_main.help_command, bot_main.echo]


# ---------------------------------------------------------------- how it starts


class Calls(list):
    delete: AsyncMock


@pytest.fixture
def started(monkeypatch):
    calls = Calls()
    delete = AsyncMock(return_value=True)

    async def polling(self, *bots, **kwargs):
        calls.append(("polling", bots))

    monkeypatch.setattr(Bot, "delete_webhook", delete)
    monkeypatch.setattr(Dispatcher, "start_polling", polling)
    monkeypatch.setattr(bot_main.web, "run_app", lambda app, **kw: calls.append(("webhook", app, kw)))
    calls.delete = delete
    return calls


def test_polling_by_default_removes_a_webhook_first(started):
    assert bot_main.main({"TELEGRAM_BOT_TOKEN": TOKEN}) == 0
    assert [c[0] for c in started] == ["polling"]
    started.delete.assert_awaited_once()


def test_webhook_on_the_platforms_address(started):
    assert bot_main.main({**WEBHOOK, "PORT": "3000"}) == 0
    mode, app, kwargs = started[0]
    assert mode == "webhook" and kwargs["host"] == "0.0.0.0" and kwargs["port"] == 3000
    assert any(getattr(r, "path", "") == "/telegram" or "/telegram" in str(r) for r in app.router.resources())


def test_the_webhook_is_set_with_its_secret(monkeypatch, started):
    set_webhook = AsyncMock(return_value=True)
    monkeypatch.setattr(Bot, "set_webhook", set_webhook)
    bot = Bot(token=TOKEN)
    dispatcher = bot_main.build_dispatcher()
    bot_main.run_webhook(bot, dispatcher, load(WEBHOOK))
    asyncio.run(dispatcher.emit_startup(bot=bot))
    set_webhook.assert_awaited_once_with("https://bot.example.net/telegram", secret_token="s3cr3t_-x")


def test_a_missing_token_stops_with_a_clear_message(started, caplog):
    with caplog.at_level(logging.ERROR, logger="bot"):
        assert bot_main.main({}) == 1
    assert not started and "Bot token missing: set TELEGRAM_BOT_TOKEN" in caplog.text


@pytest.mark.parametrize("token", [TOKEN, "not-a-token"])
def test_a_rejected_token_stops_with_a_clear_message(monkeypatch, caplog, token):
    async def rejected(self, *bots, **kwargs):
        raise TelegramUnauthorizedError(method=MagicMock(), message="Unauthorized")

    monkeypatch.setattr(Bot, "delete_webhook", AsyncMock(return_value=True))
    monkeypatch.setattr(Dispatcher, "start_polling", rejected)
    with caplog.at_level(logging.ERROR, logger="bot"):
        assert bot_main.main({"TELEGRAM_BOT_TOKEN": token}) == 1
    assert "Bot token rejected" in caplog.text and token not in caplog.text


def test_log_lines_never_show_the_token():
    formatter = bot_main.HideToken(TOKEN, "%(message)s")
    try:
        raise RuntimeError(f"failed for {TOKEN}")
    except RuntimeError:
        record = logging.LogRecord("aiogram", logging.ERROR, __file__, 1, "token %s", (TOKEN,), sys.exc_info())
    text = formatter.format(record)
    assert TOKEN not in text and "[token hidden]" in text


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


def test_each_answer_to_getupdates_is_a_heartbeat():
    heartbeat, lines, clock = _heartbeat()
    middleware = bot_main.HeartbeatMiddleware(heartbeat)

    async def answered(bot, method):
        return MagicMock(ok=True)

    asyncio.run(middleware(answered, MagicMock(), bot_main.GetUpdates()))
    clock.now += 120
    asyncio.run(middleware(answered, MagicMock(), MagicMock()))  # another method: not long polling's answer
    assert lines == ["bot-heartbeat getUpdates"]


def test_the_bot_beats_on_getupdates_and_on_every_update(started, monkeypatch):
    made, bots = [], []
    real = bot_main.build_dispatcher

    class Recorded(Bot):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            bots.append(self)

    monkeypatch.setattr(bot_main, "Bot", Recorded)
    monkeypatch.setattr(bot_main, "build_dispatcher", lambda heartbeat=None: made.append(real(heartbeat)) or made[-1])
    assert bot_main.main({"TELEGRAM_BOT_TOKEN": TOKEN}) == 0
    plain = len(real().update.outer_middleware)
    assert len(made[0].update.outer_middleware) == plain + 1
    assert any(isinstance(m, bot_main.HeartbeatMiddleware) for m in bots[0].session.middleware)
    heartbeat, lines, _ = _heartbeat()
    handled = AsyncMock(return_value="done")
    result = asyncio.run(bot_main.beat_on_update(heartbeat)(handled, MagicMock(), {}))
    assert result == "done" and lines == ["bot-heartbeat update"]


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
def test_a_webhook_is_healthy_when_it_is_ours_and_telegram_could_deliver(url, error_at, healthy):
    assert webhook_healthy(url, error_at, "https://bot.example.net/telegram", now=1000) is healthy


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
        asyncio.run(watch_webhook(info, "https://bot.example.net/telegram", heartbeat, sleep=sleep))
    assert lines == ["bot-heartbeat webhook"] and waits == [60, 60]


def test_webhook_mode_beats_once_set_and_watches_until_it_stops(monkeypatch, started):
    monkeypatch.setattr(Bot, "set_webhook", AsyncMock(return_value=True))
    watched = []

    async def watch(get_info, url, beating):
        watched.append(url)
        await asyncio.sleep(3600)

    monkeypatch.setattr(bot_main, "watch_webhook", watch)
    heartbeat, lines, _ = _heartbeat()
    bot = Bot(token=TOKEN)
    dispatcher = bot_main.build_dispatcher(heartbeat)
    bot_main.run_webhook(bot, dispatcher, load(WEBHOOK), heartbeat)

    async def run():
        await dispatcher.emit_startup(bot=bot)
        await asyncio.sleep(0)
        await dispatcher.emit_shutdown(bot=bot)  # cancels the watch

    asyncio.run(run())
    assert lines == ["bot-heartbeat webhook"] and watched == ["https://bot.example.net/telegram"]
