import csv
import io
from datetime import timedelta

from app import clock
from app.config import settings


# ------------------------------------------------------------------ names + freeze
def test_account_names(client):
    a = client.post("/v1/accounts", json={"credit_limit": 1000, "name": "  Travel card  "}).json()
    assert a["name"] == "Travel card" and a["frozen"] is False
    assert client.post("/v1/accounts", json={"credit_limit": 1000}).json()["name"] is None
    r = client.patch(f"/v1/accounts/{a['id']}", json={"name": "Business"}).json()
    assert r["name"] == "Business"
    assert client.patch(f"/v1/accounts/{a['id']}", json={"name": "   "}).json()["name"] is None   # clears
    assert client.patch("/v1/accounts/acct_nope", json={"name": "x"}).status_code == 404
    assert client.post("/v1/accounts", json={"credit_limit": 1, "name": "x" * 81}).status_code == 422


def test_freeze_declines_new_authorizations_but_not_existing_ones(api, client):
    a = api.account()
    open_hold = api.auth(a, 1_000).json()
    assert client.post(f"/v1/accounts/{a}/freeze").json()["frozen"] is True
    declined = api.auth(a, 500).json()
    assert declined["status"] == "declined" and declined["decline_reason"] == "account_frozen"
    assert api.available(a) == 99_000                                  # declined auth held nothing
    assert client.post(f"/v1/payments/{open_hold['id']}/capture").status_code == 200   # existing hold still settles
    assert client.post(f"/v1/accounts/{a}/unfreeze").json()["frozen"] is False
    assert api.auth(a, 500).json()["status"] == "authorized"


# ------------------------------------------------------------------ search + events + export
def test_search(api, client, tick):
    a = api.account()
    for m in ("Northwind Coffee", "Globex Travel", "100%_Real Store"):
        client.post("/v1/payments/authorize", json={"account_id": a, "amount": 100, "currency": "USD",
                                                    "merchant": m, "card_token": "t"}); tick()
    assert [p["merchant"] for p in client.get("/v1/payments?q=north").json()["items"]] == ["Northwind Coffee"]
    assert client.get("/v1/payments?q=COFFEE").json()["total"] == 1
    assert client.get("/v1/payments?q=%25").json()["total"] == 1       # a literal % matches only the merchant containing it
    pid = client.get("/v1/payments?q=globex").json()["items"][0]["id"]
    assert client.get(f"/v1/payments?q={pid[:8]}").json()["total"] == 1   # id prefix
    assert client.get("/v1/payments?q=zzz").json()["total"] == 0


def test_events_feed(api, client, tick):
    a, b = api.account(), api.account()
    p = api.auth(a, 100).json(); tick(); client.post(f"/v1/payments/{p['id']}/capture"); tick(); api.auth(b, 50)
    feed = client.get("/v1/events").json()["items"]
    assert [e["type"] for e in feed] == ["authorized", "captured", "authorized"]            # newest first
    assert feed[0]["merchant"] == "Acme" and feed[0]["currency"] == "USD"
    assert [e["type"] for e in client.get(f"/v1/events?account_id={a}").json()["items"]] == ["captured", "authorized"]
    assert len(client.get("/v1/events?limit=1").json()["items"]) == 1


def test_csv_export(api, client, tick):
    a = api.account()
    client.post("/v1/payments/authorize", json={"account_id": a, "amount": 250, "currency": "USD",
                                                "merchant": "=HYPERLINK(\"http://evil\")", "card_token": "t"}); tick()
    p = api.auth(a, 700).json(); client.post(f"/v1/payments/{p['id']}/capture")
    r = client.get("/v1/payments/export")
    assert r.headers["content-type"].startswith("text/csv") and "attachment" in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 2 and rows[0]["status"] == "captured" and rows[0]["captured_minor"] == "700"
    assert rows[1]["merchant"].startswith("'=")                         # formula neutralised
    only = list(csv.DictReader(io.StringIO(client.get("/v1/payments/export?status=authorized").text)))
    assert len(only) == 1
    empty = client.get("/v1/payments/export?status=voided").text
    assert empty.startswith("payment_id,") and empty.count("\n") == 1   # header only


# ------------------------------------------------------------------ simulation
def test_simulation_disabled_by_default(client):
    assert client.get("/v1/simulation").json() == {"enabled": False}
    assert client.post("/v1/simulation/skip", json={"seconds": 60}).status_code == 403


def test_skip_time_expires_holds(api, client, monkeypatch):
    monkeypatch.setattr(settings, "simulation_enabled", True)
    assert client.get("/v1/simulation").json() == {"enabled": True}
    a = api.account(); p = api.auth(a, 4_000).json(); q = api.auth(a, 1_000).json()
    client.post(f"/v1/payments/{q['id']}/capture")
    day = 86400
    r = client.post("/v1/simulation/skip", json={"seconds": day}).json()
    assert r == {"skipped_seconds": day, "expired": 0}
    held = client.get(f"/v1/payments/{p['id']}").json()
    assert held["status"] == "authorized"
    remaining = _secs(held["expires_at"]) - clock.now().timestamp()
    assert abs(remaining - (settings.auth_ttl_seconds - day)) < 5      # one day of its life is gone
    r = client.post("/v1/simulation/skip", json={"seconds": settings.auth_ttl_seconds}).json()
    assert r["expired"] == 1
    assert client.get(f"/v1/payments/{p['id']}").json()["status"] == "expired"
    assert api.available(a) == 99_000                                   # expired hold freed; the captured 1_000 stays posted
    assert client.get(f"/v1/payments/{q['id']}").json()["status"] == "captured"
    assert client.post("/v1/simulation/skip", json={"seconds": 0}).status_code == 422


def _secs(iso: str) -> float:
    from datetime import datetime
    return datetime.fromisoformat(iso).timestamp()
