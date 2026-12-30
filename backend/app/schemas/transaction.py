from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.business import GSTIN_RE

SUPPORTED_CURRENCIES = {"INR", "USD", "EUR", "GBP"}
TRANSACTION_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,39}$")

EditableTransactionStatus = Literal["draft", "active"]
TransactionStatus = Literal["draft", "active", "archived"]
TransactionSortBy = Literal[
    "created_at",
    "updated_at",
    "claimed_amount",
    "payment_due_date",
    "invoice_date",
]
SortOrder = Literal["asc", "desc"]


def _quantize_money(value: Decimal) -> Decimal:
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Enter a valid numeric monetary amount.") from exc
    if not dec.is_finite():
        raise ValueError("Amount must be a finite number.")
    if dec <= Decimal("0"):
        raise ValueError("Claimed amount must be greater than zero.")
    if dec > Decimal("999999999999.99"):
        raise ValueError("Claimed amount exceeds supported precision.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _clean_required_str(value: str, label: str, min_len: int = 1) -> str:
    cleaned = " ".join(value.strip().split())
    if len(cleaned) < min_len:
        raise ValueError(f"{label} must contain at least {min_len} characters.")
    return cleaned


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _validate_gstin_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().upper()
    if not cleaned:
        return None
    if not GSTIN_RE.match(cleaned):
        raise ValueError("Enter a valid 15-character GSTIN (for example, 27AABCU9603R1ZM).")
    return cleaned


def _validate_currency(value: str) -> str:
    cleaned = value.strip().upper()
    if cleaned not in SUPPORTED_CURRENCIES:
        supported = ", ".join(sorted(SUPPORTED_CURRENCIES))
        raise ValueError(f"Unsupported currency. Choose one of: {supported}.")
    return cleaned


class TransactionCreateRequest(BaseModel):
    """Payload to create a payment claim transaction."""

    title: str = Field(min_length=2, max_length=200)
    transaction_code: str | None = Field(default=None, max_length=40)
    po_number: str = Field(min_length=1, max_length=80)
    po_date: date | None = None
    invoice_number: str = Field(min_length=1, max_length=80)
    invoice_date: date

    buyer_name: str = Field(min_length=2, max_length=200)
    buyer_gstin: str | None = Field(default=None, max_length=15)
    buyer_contact: str | None = Field(default=None, max_length=255)

    claimed_amount: Decimal
    currency: str = Field(default="INR", min_length=3, max_length=3)
    payment_due_date: date | None = None
    payment_terms: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    status: EditableTransactionStatus = "draft"

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        return _clean_required_str(v, "Transaction title", min_len=2)

    @field_validator("buyer_name")
    @classmethod
    def validate_buyer_name(cls, v: str) -> str:
        return _clean_required_str(v, "Buyer company name", min_len=2)

    @field_validator("po_number")
    @classmethod
    def validate_po_number(cls, v: str) -> str:
        return _clean_required_str(v, "PO number", min_len=1)

    @field_validator("invoice_number")
    @classmethod
    def validate_invoice_number(cls, v: str) -> str:
        return _clean_required_str(v, "Invoice number", min_len=1)

    @field_validator("transaction_code")
    @classmethod
    def validate_transaction_code(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        if not cleaned:
            return None
        if not TRANSACTION_CODE_RE.match(cleaned):
            raise ValueError(
                "Transaction ID must be 3-40 uppercase letters, digits, hyphens, or underscores."
            )
        return cleaned

    @field_validator("buyer_gstin")
    @classmethod
    def validate_buyer_gstin(cls, v: str | None) -> str | None:
        return _validate_gstin_optional(v)

    @field_validator("buyer_contact", "payment_terms", "notes")
    @classmethod
    def validate_optional_fields(cls, v: str | None) -> str | None:
        return _clean_optional_str(v)

    @field_validator("claimed_amount")
    @classmethod
    def validate_claimed_amount(cls, v: Decimal) -> Decimal:
        return _quantize_money(v)

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, v: str) -> str:
        return _validate_currency(v)

    @model_validator(mode="after")
    def validate_dates(self) -> "TransactionCreateRequest":
        if self.po_date is not None and self.invoice_date < self.po_date:
            raise ValueError("Invoice date cannot be earlier than the Purchase Order date.")
        if self.payment_due_date is not None and self.payment_due_date < self.invoice_date:
            raise ValueError("Payment due date cannot be earlier than the invoice date.")
        return self


class TransactionUpdateRequest(BaseModel):
    """Partial update payload for an existing non-archived transaction."""

    title: str | None = Field(default=None, min_length=2, max_length=200)
    po_number: str | None = Field(default=None, min_length=1, max_length=80)
    po_date: date | None = None
    invoice_number: str | None = Field(default=None, min_length=1, max_length=80)
    invoice_date: date | None = None

    buyer_name: str | None = Field(default=None, min_length=2, max_length=200)
    buyer_gstin: str | None = Field(default=None, max_length=15)
    buyer_contact: str | None = Field(default=None, max_length=255)

    claimed_amount: Decimal | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    payment_due_date: date | None = None
    payment_terms: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    status: EditableTransactionStatus | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _clean_required_str(v, "Transaction title", min_len=2)

    @field_validator("buyer_name")
    @classmethod
    def validate_buyer_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _clean_required_str(v, "Buyer company name", min_len=2)

    @field_validator("po_number")
    @classmethod
    def validate_po_number(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _clean_required_str(v, "PO number", min_len=1)

    @field_validator("invoice_number")
    @classmethod
    def validate_invoice_number(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _clean_required_str(v, "Invoice number", min_len=1)

    @field_validator("buyer_gstin")
    @classmethod
    def validate_buyer_gstin(cls, v: str | None) -> str | None:
        return _validate_gstin_optional(v)

    @field_validator("buyer_contact", "payment_terms", "notes")
    @classmethod
    def validate_optional_fields(cls, v: str | None) -> str | None:
        return _clean_optional_str(v)

    @field_validator("claimed_amount")
    @classmethod
    def validate_claimed_amount(cls, v: Decimal | None) -> Decimal | None:
        if v is None:
            return None
        return _quantize_money(v)

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _validate_currency(v)


class TransactionActivityPublic(BaseModel):
    """Audit event projection for transaction timeline."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    action: str
    summary: str
    actor_name_snapshot: str
    changes_json: dict[str, Any] | None = None
    created_at: datetime


class TransactionSummary(BaseModel):
    """Summary projection returned in transactions listing."""

    id: str
    transaction_code: str
    title: str
    buyer_name: str
    po_number: str
    invoice_number: str
    invoice_date: date
    claimed_amount: str
    currency: str
    payment_due_date: date | None
    status: TransactionStatus
    evidence_docs_present: int = 0
    verification_status: str | None = None
    created_at: datetime
    updated_at: datetime


class TransactionDetailResponse(TransactionSummary):
    """Full transaction workspace projection including supplier snapshot and activity."""

    buyer_gstin: str | None
    buyer_contact: str | None
    po_date: date | None
    payment_terms: str | None
    notes: str | None
    supplier_name: str
    supplier_gstin: str | None
    created_by_name: str | None
    archived_at: datetime | None
    activities: list[TransactionActivityPublic]


class TransactionStatusCounts(BaseModel):
    """Live per-status counts scoped to the authenticated business."""

    all: int
    draft: int
    active: int
    archived: int


class TransactionListResponse(BaseModel):
    """Paginated transaction listing payload."""

    items: list[TransactionSummary]
    total: int
    page: int
    page_size: int
    total_pages: int
    status_counts: TransactionStatusCounts


class TransactionAnalyticsPoint(BaseModel):
    """Real database-backed transaction creation bucket for Supplier Dashboard charts."""

    bucket_key: str
    label: str
    count: int
    claimed_amount_total: str


class DocumentProcessingBreakdown(BaseModel):
    """Live document processing & review counts across the business workspace."""

    total: int
    extracted: int
    needs_review: int
    processing: int
    failed: int
    not_extracted: int


class CurrencyValueTotal(BaseModel):
    """Exact monetary total grouped by currency without mixing currencies."""

    currency: str
    total_amount: str
    transaction_count: int


class TransactionDashboardAnalyticsResponse(BaseModel):
    """Aggregated transaction & evidence health metrics scoped to one business."""

    range_key: Literal["7d", "30d", "90d", "12m"] = "30d"
    total_claims: int
    active_claims: int
    draft_claims: int
    archived_claims: int
    verified_claims: int
    pending_claims: int
    attention_claims: int
    incomplete_claims: int = 0
    claimed_value_by_currency: list[CurrencyValueTotal] = Field(default_factory=list)
    overdue_claimed_amount_by_currency: list[CurrencyValueTotal] = Field(default_factory=list)
    evidence_completeness_pct: int = 0
    pending_followups_count: int = 0
    overdue_followups_count: int = 0
    document_processing: DocumentProcessingBreakdown
    activity_series: list[TransactionAnalyticsPoint]
    recent_transactions: list[TransactionSummary]
