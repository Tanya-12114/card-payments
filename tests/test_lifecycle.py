from app import worker


def test_happy_path(api, client):
    a = api.account(); p = api.auth(a).json()
    assert p["status"] == "authorized" and api.available(a) == 90_000
    r = client.post(f"/v1/payments/{p['id']}/capture").json()
    assert r["status"] == "captured" and r["captured_amount"] == 10_000 and api.available(a) == 90_000
    r = client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 4_000}).json()
    assert r["status"] == "partially_refunded" and api.available(a) == 94_000
    r = client.post(f"/v1/payments/{p['id']}/refunds").json()
    assert r["status"] == "refunded" and r["refunded_amount"] == 10_000 and api.available(a) == 100_000
    assert client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 1}).status_code == 409
    assert [e["type"] for e in client.get(f"/v1/payments/{p['id']}").json()["events"]] == [
        "authorized", "captured", "refunded", "refunded"]


def test_partial_capture_releases_remainder(api, client):
    a = api.account(); p = api.auth(a).json()
    client.post(f"/v1/payments/{p['id']}/capture", json={"amount": 6_000})
    assert api.available(a) == 94_000
    assert client.post(f"/v1/payments/{p['id']}/capture").status_code == 409


def test_capture_over_authorization(api, client):
    a = api.account(); p = api.auth(a).json()
    assert client.post(f"/v1/payments/{p['id']}/capture", json={"amount": 10_001}).status_code == 422


def test_refund_over_captured(api, client):
    a = api.account(); p = api.auth(a).json()
    client.post(f"/v1/payments/{p['id']}/capture")
    assert client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 10_001}).status_code == 422


def test_void(api, client):
    a = api.account(); p = api.auth(a).json()
    assert client.post(f"/v1/payments/{p['id']}/void").json()["status"] == "voided"
    assert client.post(f"/v1/payments/{p['id']}/void").status_code == 200   # idempotent
    assert api.available(a) == 100_000
    assert client.post(f"/v1/payments/{p['id']}/capture").status_code == 409


def test_cannot_void_captured(api, client):
    a = api.account(); p = api.auth(a).json()
    client.post(f"/v1/payments/{p['id']}/capture")
    assert client.post(f"/v1/payments/{p['id']}/void").status_code == 409


def test_lazy_expiry_on_read(api, client, advance_past_ttl):
    a = api.account(); p = api.auth(a).json()
    advance_past_ttl()
    assert client.get(f"/v1/payments/{p['id']}").json()["status"] == "expired"
    assert api.available(a) == 100_000


def test_capture_after_expiry_persists_expiry(api, client, advance_past_ttl):
    a = api.account(); p = api.auth(a).json()
    advance_past_ttl()
    r = client.post(f"/v1/payments/{p['id']}/capture")
    assert r.status_code == 409 and r.json()["error"]["code"] == "authorization_expired"
    assert api.available(a) == 100_000                       # hold was really released, not rolled back
    assert client.get(f"/v1/payments/{p['id']}").json()["status"] == "expired"


def test_expired_hold_does_not_block_new_authorization(api, advance_past_ttl):
    a = api.account(10_000); api.auth(a, 10_000)
    assert api.auth(a, 1).json()["decline_reason"] == "insufficient_funds"
    advance_past_ttl()
    assert api.auth(a, 10_000).json()["status"] == "authorized"


def test_worker_expires(api, advance_past_ttl):
    a = api.account(); api.auth(a); api.auth(a)
    advance_past_ttl()
    assert worker.run_once() == 2 and worker.run_once() == 0
    assert api.available(a) == 100_000


def test_declines(api):
    a = api.account(5_000)
    assert api.auth(a, 10_000).json()["decline_reason"] == "insufficient_funds"
    assert api.auth(a, 100, token="tok_declined").json()["decline_reason"] == "card_declined"
    assert api.available(a) == 5_000


def test_validation_and_not_found(api, client):
    a = api.account()
    assert client.post("/v1/payments/authorize", json={
        "account_id": a, "amount": 100, "currency": "EUR", "merchant": "x", "card_token": "t"}).status_code == 422
    assert client.post("/v1/payments/authorize", json={
        "account_id": a, "amount": -5, "currency": "USD", "merchant": "x", "card_token": "t"}).status_code == 422
    assert client.get("/v1/payments/pay_nope").status_code == 404
    assert client.get("/v1/accounts/acct_nope").status_code == 404


def test_idempotent_authorize(api):
    a = api.account()
    r1 = api.auth(a, **{"Idempotency-Key": "k1"}); r2 = api.auth(a, **{"Idempotency-Key": "k1"})
    assert r1.json()["id"] == r2.json()["id"] and r2.headers["Idempotent-Replay"] == "true"
    assert api.available(a) == 90_000
    assert api.auth(a, 5, **{"Idempotency-Key": "k1"}).status_code == 422


def test_idempotent_refund_applied_once(api, client):
    a = api.account(); p = api.auth(a).json(); client.post(f"/v1/payments/{p['id']}/capture")
    h = {"Idempotency-Key": "r1"}
    client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 1_000}, headers=h)
    client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 1_000}, headers=h)
    assert client.get(f"/v1/payments/{p['id']}").json()["refunded_amount"] == 1_000


def test_api_key_auth(client, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "api_keys", "secret1,secret2")
    assert client.post("/v1/accounts", json={"credit_limit": 100}).status_code == 401
    assert client.post("/v1/accounts", json={"credit_limit": 100}, headers={"X-API-Key": "nope"}).status_code == 401
    assert client.post("/v1/accounts", json={"credit_limit": 100}, headers={"X-API-Key": "secret2"}).status_code == 201
    assert client.get("/healthz").status_code == 200


def test_health(client):
    assert client.get("/readyz").json() == {"status": "ready"}
