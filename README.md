# Card Payments API

Issuer-side card payment lifecycle — **authorize → capture → refund**, plus **void** and automatic **expiry** —
as a Dockerised FastAPI + PostgreSQL service with a background expiry worker and a **React dashboard**.

```
authorize ─┬─ void ───────────► voided
(authorized)├─ TTL elapses ────► expired        (hold released by worker or lazily on access)
            └─ capture ───────► captured ─ refund ─► partially_refunded ─ refund ─► refunded
declined (insufficient_funds / card_declined) is terminal
```

## Run it
```bash
cp .env.example .env        # optional: change passwords, set API_KEYS, AUTH_TTL_SECONDS=60 to watch expiry
make up                     # db -> migrate (one-shot) -> api (:8000) + worker + web (:3000)
open http://localhost:3000   # dashboard (click "Load demo data" on a fresh install)
open http://localhost:8000/docs   # raw API / Swagger
make test                   # runs the suite in a container against a throwaway DB
make logs | make psql | make down | make clean
```

| Container | Role |
|---|---|
| `db` | Postgres 16 (volume `pgdata`; also creates a `payments_test` DB for tests) |
| `migrate` | `alembic upgrade head`, then exits; `api` and `worker` wait for it |
| `api` | uvicorn, 2 workers, non-root, `/healthz` Docker healthcheck, `/readyz` checks the DB |
| `web` | React + TypeScript dashboard built with Vite and served by nginx (non-root, port 3000). nginx proxies `/v1` to `api`, so there is no CORS to configure |
| `worker` | every `SWEEP_INTERVAL_SECONDS` expires lapsed authorizations and prunes old idempotency keys; safe to scale (`docker compose up --scale worker=3`) |

## Dashboard
- KPI cards (available credit, on hold, posted, captured and refunded totals), scoped to all accounts or one selected account; currency switcher when accounts use more than one currency.
- Accounts panel with a posted / on-hold usage bar per account; click to filter.
- Payments table with status filter chips (with counts), pagination and a live **expiry countdown** on open authorizations.
- Click a payment for a drawer with amounts, an event timeline, and actions: **capture** (full or partial), **void**, **refund** (full or partial).
- **New authorization** form, including a "simulate decline" switch.
- Auto-refresh every 5s; clear banner when the API is unreachable; optional API-key dialog (stored in the browser).
- Every capture/refund/authorize sends an `Idempotency-Key`, regenerated when the form values change, so a double-click or retry can never apply twice.
- Light and dark themes follow the OS setting.

Frontend dev with hot reload: run the API on :8000, then `make web-dev` (UI on http://localhost:5173, proxying `/v1`).
Frontend tests (`npm test` in `frontend/`) run inside the web image build, so a failing test fails `make up`.

## Try it
```bash
A=$(curl -s -XPOST localhost:8000/v1/accounts -H 'Content-Type: application/json' -d '{"credit_limit":100000}' | jq -r .id)
P=$(curl -s -XPOST localhost:8000/v1/payments/authorize -H 'Content-Type: application/json' -H 'Idempotency-Key: order-1' \
   -d "{\"account_id\":\"$A\",\"amount\":25000,\"currency\":\"USD\",\"merchant\":\"Acme\",\"card_token\":\"tok_visa\"}" | jq -r .id)
curl -s -XPOST localhost:8000/v1/payments/$P/capture -H 'Content-Type: application/json' -d '{"amount":20000}'   # 5000 hold released
curl -s -XPOST localhost:8000/v1/payments/$P/refunds -H 'Content-Type: application/json' -d '{"amount":5000}'
curl -s localhost:8000/v1/accounts/$A      # available = limit - posted_balance - held
```
If `API_KEYS` is set, send `X-API-Key: <key>`. Use card token `tok_declined` to simulate an issuer decline.

## API (`/v1`)
| | |
|---|---|
| `POST /accounts` · `GET /accounts/{id}` | `available = credit_limit − posted_balance − held` |
| `POST /payments/authorize` | Places a hold. Declines return `201` with `status: declined` and a `decline_reason` |
| `POST /payments/{id}/capture` | Optional `amount` ≤ authorized; the uncaptured remainder of the hold is released. One capture per authorization |
| `POST /payments/{id}/void` | Only while `authorized`; repeat calls are no-ops |
| `POST /payments/{id}/refunds` | Optional `amount`; cumulative refunds ≤ captured. Status becomes `partially_refunded` then `refunded` |
| `GET /payments/{id}` | Includes `refunds` and an `events` audit trail |
| `GET /payments` | Filters `account_id`, `status`; `limit` (≤200) / `offset`; newest first; returns `{items, total}` |
| `GET /accounts` | Paginated list, `{items, total}` |
| `GET /stats` | Per-currency totals and payment counts by status; optional `account_id` |

Amounts are integer minor units. Errors look like `{"error": {"code", "message"}}`; invalid transitions are `409`,
bad amounts/currency `422`. `Idempotency-Key` is honoured on authorize, capture and refund
(same key + different body → `422`; replays carry `Idempotent-Replay: true`; keys are kept 24h).

## Design notes
- **Correctness under concurrency.** Every mutation locks the account row (`SELECT … FOR UPDATE`) and then the payment,
  always in that order, so parallel requests serialize per account: no overspend, no double capture, no deadlocks.
  `tests/test_concurrency.py` proves this with real parallel requests.
- **Idempotency** uses a transaction-scoped Postgres advisory lock per key, so simultaneous retries replay one result.
  The key record commits atomically with the business change.
- **Expiry is enforced two ways.** The worker releases holds in the background, and the API also expires lapsed holds
  lazily on read, on new authorizations for that account, and on capture/void/refund — so correctness never depends on
  the worker being up. A capture after expiry returns `409 authorization_expired`, and the release is persisted.
- **DB-level safety nets:** CHECK constraints (`held >= 0`, `refunded <= captured <= authorized`).
- **Schema changes** go through Alembic (`alembic revision --autogenerate -m "..."`); CI runs `alembic check` to catch drift.

## Configuration
`DATABASE_URL`, `AUTH_TTL_SECONDS` (default 7 days), `SWEEP_INTERVAL_SECONDS`, `SWEEP_BATCH_SIZE`,
`IDEMPOTENCY_RETENTION_HOURS`, `API_KEYS`, `LOG_LEVEL`. Logs are JSON on stdout.

## Not included (deliberately)
Real card/network integration, PCI scope handling, multi-capture, webhooks, per-tenant auth, push updates (the dashboard polls). The `card_token` is an opaque string.
