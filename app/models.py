from datetime import datetime
from enum import Enum
from typing import Optional

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

TS = DateTime(timezone=True)


class Base(DeclarativeBase):
    pass


class Status(str, Enum):
    AUTHORIZED = "authorized"
    DECLINED = "declined"
    CAPTURED = "captured"
    PARTIALLY_REFUNDED = "partially_refunded"
    REFUNDED = "refunded"
    VOIDED = "voided"
    EXPIRED = "expired"


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    frozen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    currency: Mapped[str] = mapped_column(String(3))
    credit_limit: Mapped[int] = mapped_column(BigInteger)
    posted_balance: Mapped[int] = mapped_column(BigInteger)
    held: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(TS)
    __table_args__ = (
        CheckConstraint("credit_limit > 0", name="ck_accounts_limit_positive"),
        CheckConstraint("held >= 0", name="ck_accounts_held_nonneg"),
        CheckConstraint("posted_balance >= 0", name="ck_accounts_posted_nonneg"),
    )

    @property
    def available(self) -> int:
        return self.credit_limit - self.posted_balance - self.held


class Payment(Base):
    __tablename__ = "payments"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id"), index=True)
    merchant: Mapped[str] = mapped_column(String(200))
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(20))
    authorized_amount: Mapped[int] = mapped_column(BigInteger)
    captured_amount: Mapped[int] = mapped_column(BigInteger)
    refunded_amount: Mapped[int] = mapped_column(BigInteger)
    decline_reason: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(TS)
    expires_at: Mapped[Optional[datetime]] = mapped_column(TS, nullable=True)
    refunds: Mapped[list["Refund"]] = relationship(
        order_by="Refund.created_at", lazy="selectin", cascade="all, delete-orphan")
    events: Mapped[list["PaymentEvent"]] = relationship(
        order_by="PaymentEvent.id", lazy="selectin", cascade="all, delete-orphan")
    __table_args__ = (
        Index("ix_payments_status_expires", "status", "expires_at"),
        CheckConstraint("authorized_amount > 0", name="ck_payments_auth_positive"),
        CheckConstraint("captured_amount <= authorized_amount", name="ck_payments_capture_le_auth"),
        CheckConstraint("refunded_amount <= captured_amount", name="ck_payments_refund_le_capture"),
    )


class Refund(Base):
    __tablename__ = "refunds"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    payment_id: Mapped[str] = mapped_column(ForeignKey("payments.id"), index=True)
    amount: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(TS)


class PaymentEvent(Base):
    __tablename__ = "payment_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    payment_id: Mapped[str] = mapped_column(ForeignKey("payments.id"), index=True)
    type: Mapped[str] = mapped_column(String(40))
    amount: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    at: Mapped[datetime] = mapped_column(TS)


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    scope: Mapped[str] = mapped_column(String(80), primary_key=True)
    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    status_code: Mapped[int] = mapped_column(Integer)
    response: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(TS, index=True)
