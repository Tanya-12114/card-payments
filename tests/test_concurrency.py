"""These run real parallel requests against Postgres to prove the locking holds."""
from concurrent.futures import ThreadPoolExecutor


def parallel(fn, n):
    with ThreadPoolExecutor(n) as ex:
        return list(ex.map(fn, range(n)))


def test_concurrent_authorizations_never_exceed_limit(api):
    a = api.account(50_000)                                   # room for exactly 5 x 10_000
    results = parallel(lambda i: api.auth(a, 10_000).json(), 20)
    assert sum(r["status"] == "authorized" for r in results) == 5
    assert api.available(a) == 0


def test_concurrent_captures_only_one_wins(api, client):
    a = api.account(); p = api.auth(a).json()
    codes = parallel(lambda i: client.post(f"/v1/payments/{p['id']}/capture").status_code, 10)
    assert sorted(codes) == [200] + [409] * 9
    assert api.available(a) == 90_000


def test_concurrent_refunds_cannot_overdraw(api, client):
    a = api.account(); p = api.auth(a).json(); client.post(f"/v1/payments/{p['id']}/capture")
    codes = parallel(lambda i: client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 3_000}).status_code, 8)
    assert codes.count(201) == 3                               # 3 x 3000 <= 10000 < 4 x 3000
    assert client.get(f"/v1/payments/{p['id']}").json()["refunded_amount"] == 9_000


def test_same_idempotency_key_in_parallel_creates_one_payment(api):
    a = api.account()
    ids = {r.json()["id"] for r in parallel(lambda i: api.auth(a, **{"Idempotency-Key": "same"}), 10)}
    assert len(ids) == 1 and api.available(a) == 90_000


def test_void_races_capture(api, client):
    a = api.account(); p = api.auth(a).json()
    ops = [lambda: client.post(f"/v1/payments/{p['id']}/capture").status_code,
           lambda: client.post(f"/v1/payments/{p['id']}/void").status_code]
    with ThreadPoolExecutor(2) as ex:
        codes = [f.result() for f in [ex.submit(o) for o in ops]]
    final = client.get(f"/v1/payments/{p['id']}").json()["status"]
    assert final in ("captured", "voided") and sorted(codes) == [200, 409]
    assert api.available(a) == (90_000 if final == "captured" else 100_000)
