def test_list_filter_paginate(api, client, tick):
    a, b = api.account(), api.account()
    p1 = api.auth(a, 100).json(); tick(); api.auth(a, 200); tick(); api.auth(b, 300)
    client.post(f"/v1/payments/{p1['id']}/capture")
    r = client.get("/v1/payments").json()
    assert r["total"] == 3 and [i["authorized_amount"] for i in r["items"]] == [300, 200, 100]   # newest first
    assert client.get(f"/v1/payments?account_id={a}").json()["total"] == 2
    assert client.get("/v1/payments?status=captured").json()["items"][0]["id"] == p1["id"]
    page = client.get("/v1/payments?limit=2&offset=2").json()
    assert page["total"] == 3 and len(page["items"]) == 1
    assert client.get("/v1/payments?status=bogus").status_code == 422
    assert client.get("/v1/accounts").json()["total"] == 2


def test_listing_releases_lapsed_holds(api, client, advance_past_ttl):
    a = api.account(); api.auth(a, 10_000)
    advance_past_ttl()
    accts = client.get("/v1/accounts").json()["items"]
    assert accts[0]["available"] == 100_000
    assert client.get("/v1/payments?status=expired").json()["total"] == 1


def test_stats(api, client):
    a = api.account(100_000); b = api.account(50_000)
    p = api.auth(a, 20_000).json(); api.auth(a, 5_000); api.auth(b, 1, token="tok_declined")
    client.post(f"/v1/payments/{p['id']}/capture")
    client.post(f"/v1/payments/{p['id']}/refunds", json={"amount": 2_000})
    s = client.get("/v1/stats").json()
    usd = s["by_currency"][0]
    assert usd["accounts"] == 2 and usd["credit_limit"] == 150_000
    assert usd["posted_balance"] == 18_000 and usd["held"] == 5_000 and usd["available"] == 127_000
    assert usd["captured_total"] == 20_000 and usd["refunded_total"] == 2_000
    assert s["payments_by_status"]["partially_refunded"] == 1 and s["payments_by_status"]["authorized"] == 1
    assert s["payments_by_status"]["declined"] == 1
    scoped = client.get(f"/v1/stats?account_id={b}").json()
    assert scoped["by_currency"][0]["accounts"] == 1 and scoped["payments_by_status"]["declined"] == 1
    assert scoped["payments_by_status"]["authorized"] == 0
