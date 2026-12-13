"""Business logic. Every mutation takes row locks in the same order (account, then payment)
so concurrent requests serialize per account and cannot deadlock or double-spend a hold."""
import hashlib
import json
import uuid
from datetime import timedelta
from typing import Callable, Optional

from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.orm import Session

from . import clock
from .config import settings
from .models import Account, IdempotencyKey, Payment, PaymentEvent, Refund, Status
from .schemas import AccountIn, AccountPatch, AuthorizeIn, PaymentOut


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:20]}"


def _log(p: Payment, type_: str, amount: Optional[int] = None) -> None:
    p.events.append(PaymentEvent(payment_id=p.id, type=type_, amount=amount, at=clock.now()))


# ----------------------------------------------------------------------------- locking / expiry
def lock_account(db: Session, account_id: str) -> Account:
    acct = db.execute(select(Account).where(Account.id == account_id)
                      .with_for_update().execution_options(populate_existing=True)).scalar_one_or_none()
    if not acct:
        raise ApiError(404, "account_not_found", f"No account {account_id}")
    return acct


def _lock_payment(db: Session, payment_id: str) -> tuple[Payment, Account]:
    account_id = db.scalar(select(Payment.account_id).where(Payment.id == payment_id))
    if account_id is None:
        raise ApiError(404, "payment_not_found", f"No payment {payment_id}")
    acct = lock_account(db, account_id)                      # always account first
    p = db.execute(select(Payment).where(Payment.id == payment_id)
                   .with_for_update().execution_options(populate_existing=True)).scalar_one()
    return p, acct


def _is_due(p: Payment) -> bool:
    return p.status == Status.AUTHORIZED and p.expires_at is not None and p.expires_at <= clock.now()


def _expire(p: Payment, acct: Account) -> None:
    acct.held -= p.authorized_amount
    p.status = Status.EXPIRED.value
    _log(p, "expired", p.authorized_amount)


def _expire_due_for_account(db: Session, acct: Account) -> None:
    due = db.scalars(select(Payment).where(
        Payment.account_id == acct.id, Payment.status == Status.AUTHORIZED.value,
        Payment.expires_at <= clock.now()).with_for_update()).all()
    for p in due:
        _expire(p, acct)


def _guard_expiry(db: Session, p: Payment, acct: Account) -> None:
    """If the hold lapsed, persist the expiry *then* reject (a plain raise would roll it back)."""
    if _is_due(p):
        _expire(p, acct)
        db.commit()
        raise ApiError(409, "authorization_expired", "The authorization has expired")


def expire_payment(db: Session, payment_id: str) -> bool:
    """Used by the worker; safe to run from many workers at once."""
    p, acct = _lock_payment(db, payment_id)
    if _is_due(p):
        _expire(p, acct)
        return True
    return False


def expire_due(db: Session, limit: int = 200) -> int:
    """Release lapsed holds now, so listings and stats never show stale availability."""
    ids = db.scalars(select(Payment.id).where(
        Payment.status == Status.AUTHORIZED.value, Payment.expires_at <= clock.now())
        .order_by(Payment.expires_at).limit(limit)).all()
    n = 0
    for pid in ids:
        n += expire_payment(db, pid)
        db.commit()                       # release this account's lock before taking the next
    return n


def purge_idempotency_keys(db: Session) -> int:
    cutoff = clock.now() - timedelta(hours=settings.idempotency_retention_hours)
    return db.execute(delete(IdempotencyKey).where(IdempotencyKey.created_at < cutoff)).rowcount


# ----------------------------------------------------------------------------- accounts
def _clean_name(name: Optional[str]) -> Optional[str]:
    return (name or "").strip() or None


def create_account(db: Session, d: AccountIn) -> Account:
    acct = Account(id=new_id("acct"), name=_clean_name(d.name), frozen=False, currency=d.currency.upper(),
                   credit_limit=d.credit_limit, posted_balance=0, held=0, created_at=clock.now())
    db.add(acct)
    db.flush()
    return acct


def rename_account(db: Session, account_id: str, patch: AccountPatch) -> Account:
    acct = lock_account(db, account_id)
    acct.name = _clean_name(patch.name)
    db.flush()
    return acct


def set_frozen(db: Session, account_id: str, frozen: bool) -> Account:
    acct = lock_account(db, account_id)
    acct.frozen = frozen
    db.flush()
    return acct


def get_account(db: Session, account_id: str) -> Account:
    acct = lock_account(db, account_id)
    _expire_due_for_account(db, acct)
    db.commit()
    return acct


# ----------------------------------------------------------------------------- payments
def authorize(db: Session, d: AuthorizeIn) -> Payment:
    acct = lock_account(db, d.account_id)
    currency = d.currency.upper()
    if currency != acct.currency:
        raise ApiError(422, "currency_mismatch", f"Account currency is {acct.currency}")
    _expire_due_for_account(db, acct)                       # lapsed holds must not block new spend
    t = clock.now()
    p = Payment(id=new_id("pay"), account_id=acct.id, merchant=d.merchant, currency=currency,
                status=Status.DECLINED.value, authorized_amount=d.amount, captured_amount=0,
                refunded_amount=0, created_at=t)
    reason = ("account_frozen" if acct.frozen
              else "card_declined" if d.card_token == "tok_declined"
              else "insufficient_funds" if d.amount > acct.available else None)
    if reason:
        p.decline_reason = reason
        _log(p, "declined", d.amount)
    else:
        acct.held += d.amount
        p.status = Status.AUTHORIZED.value
        p.expires_at = t + timedelta(seconds=settings.auth_ttl_seconds)
        _log(p, "authorized", d.amount)
    db.add(p)
    db.flush()
    return p


def get_payment(db: Session, payment_id: str) -> Payment:
    p = db.get(Payment, payment_id)
    if not p:
        raise ApiError(404, "payment_not_found", f"No payment {payment_id}")
    if _is_due(p):
        p, acct = _lock_payment(db, payment_id)
        if _is_due(p):
            _expire(p, acct)
        db.commit()
    return p


def capture(db: Session, payment_id: str, amount: Optional[int]) -> Payment:
    p, acct = _lock_payment(db, payment_id)
    _guard_expiry(db, p, acct)
    if p.status != Status.AUTHORIZED:
        raise ApiError(409, "invalid_state", f"Cannot capture a payment that is {p.status}")
    amt = amount if amount is not None else p.authorized_amount
    if amt > p.authorized_amount:
        raise ApiError(422, "amount_exceeds_authorization",
                       f"Capture {amt} exceeds authorized {p.authorized_amount}")
    acct.held -= p.authorized_amount          # release the full hold, including any uncaptured remainder
    acct.posted_balance += amt
    p.captured_amount = amt
    p.status = Status.CAPTURED.value
    _log(p, "captured", amt)
    if amt < p.authorized_amount:
        _log(p, "hold_released", p.authorized_amount - amt)
    db.flush()
    return p


def void(db: Session, payment_id: str) -> Payment:
    p, acct = _lock_payment(db, payment_id)
    if p.status == Status.VOIDED:
        return p
    _guard_expiry(db, p, acct)
    if p.status != Status.AUTHORIZED:
        raise ApiError(409, "invalid_state", f"Cannot void a payment that is {p.status}")
    acct.held -= p.authorized_amount
    p.status = Status.VOIDED.value
    _log(p, "voided", p.authorized_amount)
    db.flush()
    return p


def refund(db: Session, payment_id: str, amount: Optional[int]) -> Payment:
    p, acct = _lock_payment(db, payment_id)
    _guard_expiry(db, p, acct)
    if p.status not in (Status.CAPTURED, Status.PARTIALLY_REFUNDED):
        raise ApiError(409, "invalid_state", f"Cannot refund a payment that is {p.status}")
    remaining = p.captured_amount - p.refunded_amount
    amt = amount if amount is not None else remaining
    if amt > remaining:
        raise ApiError(422, "amount_exceeds_captured", f"Only {remaining} left to refund")
    acct.posted_balance -= amt
    p.refunded_amount += amt
    p.refunds.append(Refund(id=new_id("re"), payment_id=p.id, amount=amt, created_at=clock.now()))
    p.status = (Status.REFUNDED if p.refunded_amount == p.captured_amount
                else Status.PARTIALLY_REFUNDED).value
    _log(p, "refunded", amt)
    db.flush()
    return p


# ----------------------------------------------------------------------------- listings / stats
def list_accounts(db: Session, limit: int, offset: int) -> tuple[list[Account], int]:
    expire_due(db)
    total = db.scalar(select(func.count()).select_from(Account)) or 0
    items = db.scalars(select(Account).order_by(Account.created_at.desc(), Account.id.desc())
                       .limit(limit).offset(offset).execution_options(populate_existing=True)).all()
    return list(items), total


def _like(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _payment_conds(account_id: Optional[str], status: Optional[str], q: Optional[str]) -> list:
    if status and status not in {s.value for s in Status}:
        raise ApiError(422, "invalid_status", f"Unknown status {status!r}")
    conds = []
    if account_id:
        conds.append(Payment.account_id == account_id)
    if status:
        conds.append(Payment.status == status)
    if q and q.strip():
        pat = _like(q.strip())
        conds.append(or_(Payment.merchant.ilike(pat, escape="\\"), Payment.id.ilike(pat, escape="\\")))
    return conds


def list_payments(db: Session, account_id: Optional[str], status: Optional[str],
                  limit: int, offset: int, q: Optional[str] = None) -> tuple[list[Payment], int]:
    conds = _payment_conds(account_id, status, q)
    expire_due(db)
    total = db.scalar(select(func.count()).select_from(Payment).where(*conds)) or 0
    items = db.scalars(select(Payment).where(*conds)
                       .order_by(Payment.created_at.desc(), Payment.id.desc())
                       .limit(limit).offset(offset).execution_options(populate_existing=True)).all()
    return list(items), total


def export_payments(db: Session, account_id: Optional[str], status: Optional[str], q: Optional[str],
                    cap: int = 10_000) -> list[dict]:
    conds = _payment_conds(account_id, status, q)
    expire_due(db)
    rows = db.execute(
        select(Payment.id, Payment.account_id, Account.name, Payment.merchant, Payment.currency, Payment.status,
               Payment.authorized_amount, Payment.captured_amount, Payment.refunded_amount,
               Payment.decline_reason, Payment.created_at, Payment.expires_at)
        .join(Account, Account.id == Payment.account_id).where(*conds)
        .order_by(Payment.created_at.desc(), Payment.id.desc()).limit(cap)).all()
    keys = ["payment_id", "account_id", "account_name", "merchant", "currency", "status", "authorized_minor",
            "captured_minor", "refunded_minor", "decline_reason", "created_at", "expires_at"]
    return [dict(zip(keys, r)) for r in rows]


def list_events(db: Session, account_id: Optional[str], limit: int) -> list[dict]:
    expire_due(db)
    q = (select(PaymentEvent.id, PaymentEvent.type, PaymentEvent.amount, PaymentEvent.at, Payment.id,
                Payment.merchant, Payment.account_id, Payment.currency)
         .join(Payment, Payment.id == PaymentEvent.payment_id))
    if account_id:
        q = q.where(Payment.account_id == account_id)
    rows = db.execute(q.order_by(PaymentEvent.at.desc(), PaymentEvent.id.desc()).limit(limit)).all()
    keys = ["id", "type", "amount", "at", "payment_id", "merchant", "account_id", "currency"]
    return [dict(zip(keys, r)) for r in rows]


def fast_forward(db: Session, seconds: int) -> dict:
    """Simulation only: age every stored timestamp by `seconds`, as if that much time had passed,
    then release any holds that lapsed. Takes every account lock first, like every other writer."""
    if not settings.simulation_enabled:
        raise ApiError(403, "simulation_disabled", "Time simulation is disabled on this server")
    delta = timedelta(seconds=seconds)
    db.execute(select(Account.id).order_by(Account.id).with_for_update()).all()
    db.execute(update(Account).values(created_at=Account.created_at - delta))
    db.execute(update(Payment).values(created_at=Payment.created_at - delta, expires_at=Payment.expires_at - delta))
    db.execute(update(Refund).values(created_at=Refund.created_at - delta))
    db.execute(update(PaymentEvent).values(at=PaymentEvent.at - delta))
    db.execute(update(IdempotencyKey).values(created_at=IdempotencyKey.created_at - delta))
    db.commit()
    return {"skipped_seconds": seconds, "expired": expire_due(db, 1000)}


def stats(db: Session, account_id: Optional[str] = None) -> dict:
    expire_due(db)
    a_conds = [Account.id == account_id] if account_id else []
    p_conds = [Payment.account_id == account_id] if account_id else []
    rows = db.execute(select(Account.currency, func.count(), func.sum(Account.credit_limit),
                             func.sum(Account.posted_balance), func.sum(Account.held))
                      .where(*a_conds).group_by(Account.currency)).all()
    money = {c: (cap, posted, held) for c, _, cap, posted, held in
             [(r[0], r[1], r[2], r[3], r[4]) for r in rows]}
    pay = {r[0]: (r[1], r[2]) for r in db.execute(
        select(Payment.currency, func.sum(Payment.captured_amount), func.sum(Payment.refunded_amount))
        .where(*p_conds).group_by(Payment.currency)).all()}
    by_currency = []
    for r in sorted(rows, key=lambda r: r[0]):
        cur, count, cap, posted, held = r[0], r[1], int(r[2]), int(r[3]), int(r[4])
        cap_total, ref_total = pay.get(cur, (0, 0))
        by_currency.append({"currency": cur, "accounts": count, "credit_limit": cap,
                            "posted_balance": posted, "held": held, "available": cap - posted - held,
                            "captured_total": int(cap_total or 0), "refunded_total": int(ref_total or 0)})
    by_status = {s.value: 0 for s in Status}
    for st, n in db.execute(select(Payment.status, func.count()).where(*p_conds).group_by(Payment.status)):
        by_status[st] = n
    return {"by_currency": by_currency, "payments_by_status": by_status}


# ----------------------------------------------------------------------------- idempotency
def run_idempotent(db: Session, scope: str, key: Optional[str], body: dict,
                   fn: Callable[[], tuple[int, dict]]) -> tuple[int, dict, bool]:
    """Returns (status, payload, replayed). A transaction-scoped advisory lock serializes
    concurrent requests that share a key, so the loser replays the winner's stored response."""
    if not key:
        code, payload = fn()
        return code, payload, False
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"{scope}|{key}"})
    fp = hashlib.sha256(json.dumps(body, sort_keys=True, default=str).encode()).hexdigest()
    rec = db.get(IdempotencyKey, (scope, key))
    if rec:
        if rec.fingerprint != fp:
            raise ApiError(422, "idempotency_key_reuse", "Idempotency-Key was used with a different request")
        return rec.status_code, rec.response, True
    code, payload = fn()
    db.add(IdempotencyKey(scope=scope, key=key, fingerprint=fp, status_code=code,
                          response=payload, created_at=clock.now()))
    db.flush()
    return code, payload, False


def dump(p: Payment) -> dict:
    return PaymentOut.model_validate(p).model_dump(mode="json")
