import csv
import hmac
import io
import logging
import time
from typing import Optional

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import logs, service as svc
from .config import settings
from .db import get_db
from .schemas import (AccountIn, AccountList, AccountOut, AccountPatch, AuthorizeIn, CaptureIn, FeedOut,
                      PaymentList, RefundIn, SimulationOut, SkipIn, SkipOut, StatsOut)

logs.setup(settings.log_level)
log = logging.getLogger("api")

app = FastAPI(title="Card Payments API", version="1.0.0",
              description="Issuer-side card payment lifecycle: authorize, capture, refund, void, expiry.")


@app.exception_handler(svc.ApiError)
async def api_error(_: Request, e: svc.ApiError):
    return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status)


@app.middleware("http")
async def access_log(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    if request.url.path not in ("/healthz", "/readyz"):
        log.info("request", extra={"method": request.method, "path": request.url.path,
                                   "status": response.status_code,
                                   "ms": round((time.perf_counter() - start) * 1000, 1)})
    return response


def require_api_key(x_api_key: Optional[str] = Header(None)) -> None:
    keys = settings.api_key_set
    if keys and not (x_api_key and any(hmac.compare_digest(x_api_key, k) for k in keys)):
        raise HTTPException(401, "Missing or invalid X-API-Key")


router = APIRouter(prefix="/v1", dependencies=[Depends(require_api_key)])
Key = Header(None, alias="Idempotency-Key", max_length=255)


def respond(db: Session, scope: str, key: Optional[str], body: dict, fn) -> JSONResponse:
    code, payload, replay = svc.run_idempotent(db, scope, key, body, fn)
    db.commit()
    return JSONResponse(payload, status_code=code, headers={"Idempotent-Replay": "true"} if replay else None)


@router.post("/accounts", status_code=201, response_model=AccountOut)
def create_account(body: AccountIn, db: Session = Depends(get_db)):
    acct = svc.create_account(db, body)
    db.commit()
    return acct


@router.get("/accounts", response_model=AccountList)
def list_accounts(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                  db: Session = Depends(get_db)):
    items, total = svc.list_accounts(db, limit, offset)
    return {"items": items, "total": total}


@router.get("/stats", response_model=StatsOut)
def stats(account_id: Optional[str] = None, db: Session = Depends(get_db)):
    return svc.stats(db, account_id)


@router.patch("/accounts/{account_id}", response_model=AccountOut)
def rename_account(account_id: str, body: AccountPatch, db: Session = Depends(get_db)):
    acct = svc.rename_account(db, account_id, body)
    db.commit()
    return acct


@router.post("/accounts/{account_id}/freeze", response_model=AccountOut)
def freeze_account(account_id: str, db: Session = Depends(get_db)):
    acct = svc.set_frozen(db, account_id, True)
    db.commit()
    return acct


@router.post("/accounts/{account_id}/unfreeze", response_model=AccountOut)
def unfreeze_account(account_id: str, db: Session = Depends(get_db)):
    acct = svc.set_frozen(db, account_id, False)
    db.commit()
    return acct


@router.get("/accounts/{account_id}", response_model=AccountOut)
def read_account(account_id: str, db: Session = Depends(get_db)):
    return svc.get_account(db, account_id)


@router.post("/payments/authorize")
def authorize(body: AuthorizeIn, db: Session = Depends(get_db), idempotency_key: Optional[str] = Key):
    return respond(db, "authorize", idempotency_key, body.model_dump(),
                   lambda: (201, svc.dump(svc.authorize(db, body))))


@router.get("/payments", response_model=PaymentList)
def list_payments(account_id: Optional[str] = None, status: Optional[str] = None,
                  q: Optional[str] = Query(None, max_length=100),
                  limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                  db: Session = Depends(get_db)):
    items, total = svc.list_payments(db, account_id, status, limit, offset, q)
    return {"items": items, "total": total}


def _csv_safe(v):
    """Neutralise spreadsheet formula injection in text that a merchant controls."""
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


@router.get("/payments/export")
def export_payments(account_id: Optional[str] = None, status: Optional[str] = None,
                    q: Optional[str] = Query(None, max_length=100), db: Session = Depends(get_db)):
    rows = svc.export_payments(db, account_id, status, q)
    buf = io.StringIO()
    w = csv.writer(buf)
    if rows:
        w.writerow(rows[0].keys())
    else:
        w.writerow(["payment_id", "account_id", "account_name", "merchant", "currency", "status", "authorized_minor",
                    "captured_minor", "refunded_minor", "decline_reason", "created_at", "expires_at"])
    for r in rows:
        w.writerow([_csv_safe(v) if isinstance(v, str) else ("" if v is None else v.isoformat() if hasattr(v, "isoformat") else v)
                    for v in r.values()])
    return Response(buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="payments.csv"'})


@router.get("/payments/{payment_id}")
def read_payment(payment_id: str, db: Session = Depends(get_db)):
    return JSONResponse(svc.dump(svc.get_payment(db, payment_id)))


@router.post("/payments/{payment_id}/capture")
def capture(payment_id: str, body: CaptureIn = CaptureIn(), db: Session = Depends(get_db),
            idempotency_key: Optional[str] = Key):
    return respond(db, f"capture:{payment_id}", idempotency_key, body.model_dump(),
                   lambda: (200, svc.dump(svc.capture(db, payment_id, body.amount))))


@router.post("/payments/{payment_id}/void")
def void(payment_id: str, db: Session = Depends(get_db)):
    p = svc.void(db, payment_id)
    payload = svc.dump(p)
    db.commit()
    return JSONResponse(payload)


@router.post("/payments/{payment_id}/refunds")
def refund(payment_id: str, body: RefundIn = RefundIn(), db: Session = Depends(get_db),
           idempotency_key: Optional[str] = Key):
    return respond(db, f"refund:{payment_id}", idempotency_key, body.model_dump(),
                   lambda: (201, svc.dump(svc.refund(db, payment_id, body.amount))))


@router.get("/events", response_model=FeedOut)
def events(account_id: Optional[str] = None, limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    return {"items": svc.list_events(db, account_id, limit)}


@router.get("/simulation", response_model=SimulationOut)
def simulation():
    return {"enabled": settings.simulation_enabled}


@router.post("/simulation/skip", response_model=SkipOut)
def simulation_skip(body: SkipIn, db: Session = Depends(get_db)):
    return svc.fast_forward(db, body.seconds)


app.include_router(router)


@app.get("/healthz", include_in_schema=False)
def healthz():
    return {"status": "ok"}


@app.get("/readyz", include_in_schema=False)
def readyz(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse({"status": "db_unavailable"}, status_code=503)
    return {"status": "ready"}
