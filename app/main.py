import hmac
import logging
import time
from typing import Optional

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import logs, service as svc
from .config import settings
from .db import get_db
from .schemas import (AccountIn, AccountList, AccountOut, AuthorizeIn, CaptureIn, PaymentList,
                      RefundIn, StatsOut)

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


@router.get("/accounts/{account_id}", response_model=AccountOut)
def read_account(account_id: str, db: Session = Depends(get_db)):
    return svc.get_account(db, account_id)


@router.post("/payments/authorize")
def authorize(body: AuthorizeIn, db: Session = Depends(get_db), idempotency_key: Optional[str] = Key):
    return respond(db, "authorize", idempotency_key, body.model_dump(),
                   lambda: (201, svc.dump(svc.authorize(db, body))))


@router.get("/payments", response_model=PaymentList)
def list_payments(account_id: Optional[str] = None, status: Optional[str] = None,
                  limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
                  db: Session = Depends(get_db)):
    items, total = svc.list_payments(db, account_id, status, limit, offset)
    return {"items": items, "total": total}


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
