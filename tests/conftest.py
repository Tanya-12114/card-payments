import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://payments:payments@localhost:5432/payments_test")

from datetime import timedelta  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import clock  # noqa: E402
from app.config import settings  # noqa: E402
from app.db import engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    with engine.begin() as c:
        c.execute(text("TRUNCATE idempotency_keys, payment_events, refunds, payments, accounts CASCADE"))
    monkeypatch.setattr(settings, "api_keys", "")
    t = {"now": clock.now()}
    monkeypatch.setattr(clock, "now", lambda: t["now"])
    clean.advance = lambda delta: t.update(now=t["now"] + delta)   # type: ignore[attr-defined]


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def advance_past_ttl():
    return lambda: clean.advance(timedelta(seconds=settings.auth_ttl_seconds + 1))  # type: ignore[attr-defined]


@pytest.fixture
def tick():
    return lambda seconds=1: clean.advance(timedelta(seconds=seconds))  # type: ignore[attr-defined]


class Api:
    def __init__(self, c: TestClient):
        self.c = c

    def account(self, limit=100_000) -> str:
        return self.c.post("/v1/accounts", json={"credit_limit": limit}).json()["id"]

    def auth(self, acct, amount=10_000, token="tok_ok", **headers):
        return self.c.post("/v1/payments/authorize", headers=headers, json={
            "account_id": acct, "amount": amount, "currency": "USD", "merchant": "Acme", "card_token": token})

    def available(self, acct) -> int:
        return self.c.get(f"/v1/accounts/{acct}").json()["available"]


@pytest.fixture
def api(client):
    return Api(client)
