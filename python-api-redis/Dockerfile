# A Python API served by Uvicorn as an unprivileged user.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8000
WORKDIR /app
# requirements.txt pins every package with its hashes (made from requirements.in, see the README): pip refuses
# anything not listed or with a different hash
COPY requirements.txt ./
RUN pip install --require-hashes --no-deps -r requirements.txt
COPY app ./app
RUN useradd --system --uid 10001 app
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/health' % (os.environ.get('PORT') or '8000'), timeout=3)" || exit 1
# An empty PORT means the default. --proxy-headers: the platform's proxy terminates HTTPS in front of the app.
# X-Forwarded-* headers are believed only from the addresses in FORWARDED_ALLOW_IPS (comma-separated addresses or
# networks; empty means 127.0.0.1, this container only). Set it to your proxy's network, never '*': any other
# peer could then claim any client address or scheme (see the README).
CMD ["sh", "-c", "exec uvicorn --factory app.main:create_app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips \"${FORWARDED_ALLOW_IPS:-127.0.0.1}\""]
