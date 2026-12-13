"""Expiry worker: releases holds on authorizations whose TTL has passed and prunes old
idempotency keys. Run any number of replicas; row locks + re-checks make it safe."""
import logging
import signal
import threading

from sqlalchemy import select

from . import clock, logs, service as svc
from .config import settings
from .db import SessionLocal
from .models import Payment, Status

log = logging.getLogger("worker")


def run_once() -> int:
    with SessionLocal() as db:
        ids = db.scalars(select(Payment.id).where(
            Payment.status == Status.AUTHORIZED.value, Payment.expires_at <= clock.now())
            .order_by(Payment.expires_at).limit(settings.sweep_batch_size)).all()
    expired = 0
    for pid in ids:
        try:
            with SessionLocal() as db:
                if svc.expire_payment(db, pid):
                    expired += 1
                db.commit()
        except Exception:
            log.exception("failed to expire payment", extra={"payment_id": pid})
    return expired


def main() -> None:
    logs.setup(settings.log_level)
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    log.info("worker started", extra={"interval": settings.sweep_interval_seconds})
    while not stop.is_set():
        try:
            n = run_once()
            with SessionLocal() as db:
                purged = svc.purge_idempotency_keys(db)
                db.commit()
            if n or purged:
                log.info("sweep", extra={"expired": n, "purged_idempotency_keys": purged})
            if n >= settings.sweep_batch_size:
                continue                              # backlog: go again immediately
        except Exception:
            log.exception("sweep failed")
        stop.wait(settings.sweep_interval_seconds)
    log.info("worker stopped")


if __name__ == "__main__":
    main()
