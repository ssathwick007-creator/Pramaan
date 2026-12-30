from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

FollowUpChannel = Literal["email", "phone", "whatsapp", "portal", "meeting", "other"]
FollowUpStatus = Literal["pending", "completed", "cancelled"]


def _clean_opt(val: str | None) -> str | None:
    if val is None:
        return None
    cleaned = val.strip()
    return cleaned or None


class PaymentFollowUpCreateRequest(BaseModel):
    """Payload to record a payment follow-up or reminder on a transaction."""

    subject: str = Field(min_length=2, max_length=200)
    channel: FollowUpChannel = "email"
    contact_person: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    followup_date: date
    next_reminder_date: date | None = None
    status: FollowUpStatus = "pending"

    @field_validator("subject")
    @classmethod
    def clean_subject(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Follow-up subject must contain at least 2 characters.")
        return cleaned

    @field_validator("contact_person", "notes")
    @classmethod
    def clean_optional(cls, v: str | None) -> str | None:
        return _clean_opt(v)

    @model_validator(mode="after")
    def validate_dates(self) -> "PaymentFollowUpCreateRequest":
        if (
            self.next_reminder_date is not None
            and self.next_reminder_date < self.followup_date
        ):
            raise ValueError("Next reminder date cannot be earlier than the follow-up date.")
        return self


class PaymentFollowUpUpdateRequest(BaseModel):
    """Partial update payload for an existing payment follow-up record."""

    subject: str | None = Field(default=None, min_length=2, max_length=200)
    channel: FollowUpChannel | None = None
    contact_person: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    followup_date: date | None = None
    next_reminder_date: date | None = None
    status: FollowUpStatus | None = None

    @field_validator("subject")
    @classmethod
    def clean_subject(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Follow-up subject must contain at least 2 characters.")
        return cleaned

    @field_validator("contact_person", "notes")
    @classmethod
    def clean_optional(cls, v: str | None) -> str | None:
        return _clean_opt(v)


class PaymentFollowUpPublic(BaseModel):
    """Public serialized payment follow-up entry with server-computed overdue indicator."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    transaction_id: str
    transaction_code: str = ""
    buyer_name: str = ""
    contact_person: str | None = None
    channel: FollowUpChannel
    subject: str
    notes: str | None = None
    followup_date: date
    next_reminder_date: date | None = None
    status: FollowUpStatus
    is_overdue: bool = False
    days_overdue: int = 0
    created_by_name_snapshot: str
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class PaymentFollowUpListResponse(BaseModel):
    """Follow-up collection with accurate counts."""

    items: list[PaymentFollowUpPublic]
    total: int
    pending_count: int
    overdue_count: int
    completed_count: int


class TransactionTimelineEventPublic(BaseModel):
    """Unified chronological event across PO/transaction, documents, verification, and follow-ups."""

    id: str
    timestamp: datetime
    category: Literal["transaction", "document", "verification", "followup"]
    event_type: str
    actor: str
    summary: str
    detail: str | None = None
    status_label: str | None = None


class TransactionTimelineResponse(BaseModel):
    """Chronological timeline response for a single transaction."""

    transaction_id: str
    transaction_code: str
    events: list[TransactionTimelineEventPublic]
    total_events: int
