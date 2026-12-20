import fakeredis
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "a-test-secret-of-some-length")
    from app.main import create_app

    with TestClient(create_app(fakeredis.FakeAsyncRedis(decode_responses=True))) as test_client:
        yield test_client


def test_health(client):
    assert client.get("/health").json() == {"status": "ok", "redis": "ok"}


def test_counter(client):
    assert client.get("/").json()["hits"] == 1
    assert client.get("/").json()["hits"] == 2


def test_tokens_are_signed(client):
    value, mac = client.post("/tokens").json()["token"].split(".")
    assert value and len(mac) == 32


def test_refuses_to_start_without_a_secret(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "")
    from app.main import create_app

    with pytest.raises(RuntimeError):
        create_app()


# Optional numeric variables: unset or empty means the default; anything else must be a number above 0.


def test_an_empty_timeout_uses_the_default(monkeypatch):
    from app.settings import load

    monkeypatch.setenv("SECRET_KEY", "a-test-secret-of-some-length")
    monkeypatch.delenv("REDIS_TIMEOUT_SECONDS", raising=False)
    assert load().redis_timeout_seconds == 2.0
    for empty in ("", "   "):
        monkeypatch.setenv("REDIS_TIMEOUT_SECONDS", empty)
        assert load().redis_timeout_seconds == 2.0


def test_a_timeout_is_read_when_set(monkeypatch):
    from app.settings import load

    monkeypatch.setenv("SECRET_KEY", "a-test-secret-of-some-length")
    monkeypatch.setenv("REDIS_TIMEOUT_SECONDS", " 0.5 ")
    assert load().redis_timeout_seconds == 0.5


@pytest.mark.parametrize("value", ["two", "0", "-1", "nan", "inf"])
def test_a_bad_timeout_stops_the_start_with_its_name(monkeypatch, value):
    from app.settings import load

    monkeypatch.setenv("SECRET_KEY", "a-test-secret-of-some-length")
    monkeypatch.setenv("REDIS_TIMEOUT_SECONDS", value)
    with pytest.raises(RuntimeError, match="REDIS_TIMEOUT_SECONDS"):
        load()


def test_an_empty_redis_url_uses_the_default(monkeypatch):
    from app.settings import load

    monkeypatch.setenv("SECRET_KEY", "a-test-secret-of-some-length")
    monkeypatch.setenv("REDIS_URL", "")
    assert load().redis_url == "redis://localhost:6379/0"


def test_the_image_treats_an_empty_port_as_the_default():
    from pathlib import Path

    dockerfile = (Path(__file__).resolve().parents[1] / "Dockerfile").read_text()
    assert "${PORT:-8000}" in dockerfile and "${PORT}" not in dockerfile
    assert "(os.environ.get('PORT') or '8000')" in dockerfile


def test_the_image_believes_forwarded_headers_only_from_the_configured_proxy():
    from pathlib import Path

    dockerfile = (Path(__file__).resolve().parents[1] / "Dockerfile").read_text()
    assert "--forwarded-allow-ips='*'" not in dockerfile and '--forwarded-allow-ips="*"' not in dockerfile
    assert '--forwarded-allow-ips \\"${FORWARDED_ALLOW_IPS:-127.0.0.1}\\"' in dockerfile
    example = (Path(__file__).resolve().parents[1] / ".env.example").read_text().splitlines()
    assert "FORWARDED_ALLOW_IPS=" in example
