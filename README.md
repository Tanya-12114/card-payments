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
open http://localhost:3000   # dashboard (create an account to begin)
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
Design language: **security print**. Pale mint paper and deep ink; engraved guilloche line-work (the patterns on banknotes); rubber stamps and receipt slips. Each lifecycle stage owns one colour everywhere (amber hold, teal posted, indigo refund, red decline). Bricolage Grotesque throughout, self-hosted, with cents set small beside the whole amount.

- **The credit line is a physical card:** gold chip, contactless mark, guilloche engraving tinted to the selected account's colour. A frozen account gets a frosted-ice overlay. Amounts roll to their new value when they change.
- **Payment slips:** a payment opens as a receipt with torn paper edges, dotted-leader totals, a net-settled line, a barcode generated from the payment ID, and a distressed rubber stamp (ON HOLD, CAPTURED, PART REFUND, REFUNDED, VOIDED, EXPIRED, DECLINED) that stamps down when it opens or changes.
- **Micro-print and watermark:** a micro-printed security thread runs under the sticky header, with a faint rosette watermark behind the page.
- **Theme:** light / dark / auto toggle in the header (remembered per browser). Built on CSS `light-dark()`, so every colour is one rule, not two.
- Line-icon set, staggered row entrances, a custom radar tooltip, `prefers-reduced-motion` respected, and a layout that works down to phone width.

- **Credit line:** available credit as the headline figure, with a posted / on-hold / limit bar. Scoped to all accounts or one account; currency switcher when accounts use more than one currency.
- **Payment lifecycle:** Authorized → Captured → Partly refunded → Refunded, with Voided / Expired / Declined as "Ended early". Each stage shows its live count and is also the filter: click to filter, click again to clear.
- **Accounts:** card-style tiles with a usage bar; click to scope everything to that account.
- **Payments table:** merchant avatars, status pills, and a **time-remaining bar and countdown** on open holds (turns red in the last 10%).
- **Payment drawer:** a stepper showing where the payment is in its lifecycle, captured/refunded progress bars, **capture** (full or partial), **void**, **refund** (full or partial), and the event timeline.
- **Empty state:** a first-run screen that explains the lifecycle and offers **Create an account**.
- **Expiry radar:** every open hold plotted on a timeline by when it will lapse (scale adapts from minutes to days), with holds due within the hour in red. Click a marker to open the payment.
- **Skip ahead:** +1 hour / +1 day / +7 days buttons make holds expire in front of you. This is a simulation: it ages every stored timestamp, then releases any holds that lapsed. Controlled by `SIMULATION_ENABLED`.
- **Named accounts:** give accounts a name when you create them and rename them later; the generated ID stays available underneath.
- **Freeze / unfreeze:** a frozen account declines every new authorization with `account_frozen` (existing holds can still be captured, voided or refunded).
- **Activity feed:** every authorize, capture, refund, void, expiry and decline across all payments, newest first; click an entry to open the payment. Scopes to the selected account.
- **Command palette (Ctrl/Cmd+K):** search payments by merchant or ID, jump to an account, and run actions (new authorization, skip time, filters, export) from the keyboard.
- **Search and CSV export** on the payments table. The export respects the current filters and neutralises spreadsheet formula injection in merchant names.
- The authorize form shows the account's available credit and warns when the account is frozen.
- Auto-refresh every 5s, a clear banner when the API is unreachable, and an an API-key prompt that appears on its own only if the server has `API_KEYS` set and rejects a request (the key is stored in the browser).
- Every authorize/capture/refund sends an `Idempotency-Key`, regenerated when the form values change, so a double-click or retry can never apply twice.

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
| `PATCH /accounts/{id}` | Rename: `{"name": "..."}`; empty clears the name. `POST /accounts` also accepts an optional `name` |
| `POST /accounts/{id}/freeze` · `/unfreeze` | A frozen account declines new authorizations (`decline_reason: account_frozen`) |
| `GET /events` | Cross-payment activity feed, newest first; filters `account_id`, `limit` (≤100) |
| `GET /payments/export` | CSV download; same filters as the list, including `q` |
| `GET /simulation` · `POST /simulation/skip` | `{enabled}`; `{"seconds": N}` ages all stored timestamps by N seconds and expires lapsed holds (403 unless `SIMULATION_ENABLED=true`) |
| `GET /payments/{id}` | Includes `refunds` and an `events` audit trail |
| `GET /payments` | Filters `account_id`, `status`, `q` (merchant or ID search); `limit` (≤200) / `offset`; newest first; returns `{items, total}` |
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
`IDEMPOTENCY_RETENTION_HOURS`, `API_KEYS`, `SIMULATION_ENABLED` (default `false` in the app, `true` in the Compose file; lets the dashboard skip time), `LOG_LEVEL`. Logs are JSON on stdout.

## Not included (deliberately)
Real card/network integration, PCI scope handling, multi-capture, webhooks, per-tenant auth, push updates (the dashboard polls). The `card_token` is an opaque string.
