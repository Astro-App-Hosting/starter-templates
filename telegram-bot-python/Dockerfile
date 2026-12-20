# A Telegram bot (python-telegram-bot) run as an unprivileged user. It needs no address of its own: with long polling
# it asks Telegram for messages itself. In webhook mode (WEBHOOK_URL set) it listens on PORT for Telegram's requests.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8080
WORKDIR /app
# requirements.txt pins every package with its hashes (made from requirements.in, see the README): pip refuses
# anything not listed or with a different hash
COPY requirements.txt ./
RUN pip install --require-hashes --no-deps -r requirements.txt
COPY bot ./bot
RUN useradd --system --uid 10001 bot
USER bot
# Only used in webhook mode
EXPOSE 8080
# No HEALTHCHECK: the bot counts as running while its process runs (a polling bot answers no requests)
CMD ["python", "-m", "bot.main"]
