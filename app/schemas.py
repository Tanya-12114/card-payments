from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class AccountIn(BaseModel):
    credit_limit: int = Field(gt=0, le=10**12)
    currency: str = Field("USD", min_length=3, max_length=3)


class AccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    currency: str
    credit_limit: int
    posted_balance: int
    held: int
    available: int


class AuthorizeIn(BaseModel):
    account_id: str
    amount: int = Field(gt=0, le=10**12)
    currency: str = Field(min_length=3, max_length=3)
    merchant: str = Field(min_length=1, max_length=200)
    card_token: str = Field(min_length=1, max_length=100)  # "tok_declined" simulates an issuer decline


class CaptureIn(BaseModel):
    amount: Optional[int] = Field(None, gt=0)   # omitted = full authorized amount


class RefundIn(BaseModel):
    amount: Optional[int] = Field(None, gt=0)   # omitted = everything still refundable


class RefundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    amount: int
    created_at: datetime


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    type: str
    amount: Optional[int]
    at: datetime


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    account_id: str
    merchant: str
    currency: str
    status: str
    authorized_amount: int
    captured_amount: int
    refunded_amount: int
    decline_reason: Optional[str]
    created_at: datetime
    expires_at: Optional[datetime]
    refunds: list[RefundOut]
    events: list[EventOut]


class AccountList(BaseModel):
    items: list[AccountOut]
    total: int


class PaymentList(BaseModel):
    items: list[PaymentOut]
    total: int


class CurrencyStats(BaseModel):
    currency: str
    accounts: int
    credit_limit: int
    posted_balance: int
    held: int
    available: int
    captured_total: int
    refunded_total: int


class StatsOut(BaseModel):
    by_currency: list[CurrencyStats]
    payments_by_status: dict[str, int]
