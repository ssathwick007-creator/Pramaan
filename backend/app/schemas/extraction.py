from datetime import datetime
from decimal import Decimal, InvalidOperation
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ProcessingStatus = Literal["pending", "processing", "completed", "failed"]
RunReviewStatus = Literal["pending_review", "needs_review", "accepted", "rejected"]
ItemReviewStatus = Literal["pending", "accepted", "corrected", "rejected"]
ExtractionMethod = Literal["pymupdf_text", "rapidocr_pdf", "rapidocr_image", "multimodal_only"]

_NULL_LIKE_VALUES = {"", "null", "none", "n/a", "na", "nil", "unknown", "-", "--", "—"}


def _normalize_optional_text(value: Any, max_len: int = 500) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    text = str(value).strip()
    if text.lower() in _NULL_LIKE_VALUES:
        return None
    return text[:max_len]


def _normalize_optional_decimal(value: Any) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    text = str(value).strip()
    if text.lower() in _NULL_LIKE_VALUES:
        return None
    # Strip common currency symbols and thousands separators cleanly
    cleaned = re.sub(r"[₹$€£,\s]", "", text)
    if not cleaned:
        return None
    try:
        dec = Decimal(cleaned)
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid numeric value: {value}") from exc
    if not dec.is_finite():
        raise ValueError("Numeric value must be finite.")
    return dec


def _clamp_confidence(value: Any) -> float:
    if value is None or isinstance(value, bool):
        return 0.0
    try:
        num = float(value)
    except (TypeError, ValueError):
        return 0.0
    if num != num:  # NaN
        return 0.0
    return max(0.0, min(1.0, round(num, 4)))


class AIExtractedFieldItem(BaseModel):
    """Strict schema for one scalar field returned by the AI extraction provider."""

    model_config = ConfigDict(extra="ignore")

    value: str | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source_page: int | None = Field(default=None, ge=1)
    source_snippet: str | None = Field(default=None, max_length=300)

    @field_validator("value", mode="before")
    @classmethod
    def clean_value(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=500)

    @field_validator("confidence", mode="before")
    @classmethod
    def clean_confidence(cls, v: Any) -> float:
        return _clamp_confidence(v)

    @field_validator("source_page", mode="before")
    @classmethod
    def clean_source_page(cls, v: Any) -> int | None:
        if v is None or isinstance(v, bool):
            return None
        try:
            page = int(v)
        except (TypeError, ValueError):
            return None
        return page if page >= 1 else None

    @field_validator("source_snippet", mode="before")
    @classmethod
    def clean_source_snippet(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=300)


class AIExtractedLineItem(BaseModel):
    """Strict schema for one line item extracted from a trade document."""

    model_config = ConfigDict(extra="ignore")

    line_number: int = Field(default=1, ge=1)
    product_code: str | None = None
    description: str | None = None
    quantity: Decimal | None = None
    unit: str | None = None
    unit_price: Decimal | None = None
    taxable_amount: Decimal | None = None
    gst_rate: Decimal | None = None
    gst_amount: Decimal | None = None
    total_amount: Decimal | None = None
    delivered_quantity: Decimal | None = None
    received_quantity: Decimal | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source_page: int | None = Field(default=None, ge=1)
    source_snippet: str | None = Field(default=None, max_length=300)

    @field_validator("product_code", mode="before")
    @classmethod
    def clean_product_code(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=80)

    @field_validator("description", mode="before")
    @classmethod
    def clean_description(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=500)

    @field_validator("unit", mode="before")
    @classmethod
    def clean_unit(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=32)

    @field_validator(
        "quantity",
        "unit_price",
        "taxable_amount",
        "gst_rate",
        "gst_amount",
        "total_amount",
        "delivered_quantity",
        "received_quantity",
        mode="before",
    )
    @classmethod
    def clean_decimals(cls, v: Any) -> Decimal | None:
        return _normalize_optional_decimal(v)

    @field_validator("confidence", mode="before")
    @classmethod
    def clean_confidence(cls, v: Any) -> float:
        return _clamp_confidence(v)

    @field_validator("source_page", mode="before")
    @classmethod
    def clean_source_page(cls, v: Any) -> int | None:
        if v is None or isinstance(v, bool):
            return None
        try:
            page = int(v)
        except (TypeError, ValueError):
            return None
        return page if page >= 1 else None

    @field_validator("source_snippet", mode="before")
    @classmethod
    def clean_source_snippet(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=300)


class AIStructuredExtractionPayload(BaseModel):
    """Top-level validated structured extraction payload produced by the AI provider."""

    model_config = ConfigDict(extra="forbid")

    document_type_detected: str | None = None
    document_number: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    document_date: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    po_reference: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    invoice_reference: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    buyer_name: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    buyer_gstin: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    buyer_address: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    supplier_name: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    supplier_gstin: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    supplier_address: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    currency: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    taxable_amount: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    cgst_amount: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    sgst_amount: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    igst_amount: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    gst_total: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    grand_total: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    delivery_date: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    vehicle_number: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    eway_bill_number: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    total_delivered_quantity: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    total_received_quantity: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    payment_terms: AIExtractedFieldItem = Field(default_factory=AIExtractedFieldItem)
    line_items: list[AIExtractedLineItem] = Field(default_factory=list)
    extraction_notes: str | None = None

    @field_validator("document_type_detected", "extraction_notes", mode="before")
    @classmethod
    def clean_meta_text(cls, v: Any) -> str | None:
        return _normalize_optional_text(v, max_len=500)


class ExtractDocumentRequest(BaseModel):
    force_reprocess: bool = False


class FieldReviewUpdateRequest(BaseModel):
    corrected_value: str | None = Field(default=None, max_length=1000)
    review_status: Literal["accepted", "corrected", "rejected"]
    review_note: str | None = Field(default=None, max_length=255)


class LineItemReviewUpdateRequest(BaseModel):
    product_code: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    quantity: Decimal | None = None
    unit: str | None = Field(default=None, max_length=32)
    unit_price: Decimal | None = None
    taxable_amount: Decimal | None = None
    gst_rate: Decimal | None = None
    gst_amount: Decimal | None = None
    total_amount: Decimal | None = None
    delivered_quantity: Decimal | None = None
    received_quantity: Decimal | None = None
    review_status: Literal["accepted", "corrected", "rejected"]

    @field_validator(
        "quantity",
        "unit_price",
        "taxable_amount",
        "gst_rate",
        "gst_amount",
        "total_amount",
        "delivered_quantity",
        "received_quantity",
        mode="before",
    )
    @classmethod
    def parse_decimal_override(cls, v: Any) -> Decimal | None:
        return _normalize_optional_decimal(v)


class BulkRunReviewRequest(BaseModel):
    decision: Literal["accept_all", "reject_run"]
    note: str | None = Field(default=None, max_length=255)


class ExtractionPageSummary(BaseModel):
    page: int
    method: str
    char_count: int
    preview: str


class ExtractedFieldPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    field_group: str
    field_key: str
    field_label: str
    value_type: str
    extracted_value: str | None
    corrected_value: str | None
    effective_value: str | None
    confidence: float | None
    source_page: int | None
    source_snippet: str | None
    review_status: ItemReviewStatus
    review_note: str | None
    reviewed_at: datetime | None
    display_order: int


class ExtractedLineItemPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    line_number: int
    product_code: str | None
    description: str | None
    quantity: str | None
    unit: str | None
    unit_price: str | None
    taxable_amount: str | None
    gst_rate: str | None
    gst_amount: str | None
    total_amount: str | None
    delivered_quantity: str | None
    received_quantity: str | None
    confidence: float | None
    source_page: int | None
    source_snippet: str | None
    original_payload_json: dict[str, Any] | None
    review_status: ItemReviewStatus
    reviewed_at: datetime | None


class ExtractionReviewEventPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    action: str
    summary: str
    actor_name_snapshot: str
    metadata_json: dict[str, Any] | None = None
    created_at: datetime


class ExtractionRunSummary(BaseModel):
    id: str
    document_id: str
    transaction_id: str
    version_number: int
    document_category: str
    processing_status: ProcessingStatus
    review_status: RunReviewStatus
    extraction_method: str | None
    ai_provider: str
    ai_model: str
    page_count: int | None
    overall_confidence: float | None
    missing_fields: list[str]
    error_message: str | None
    attempt_count: int
    started_at: datetime | None
    completed_at: datetime | None
    reviewed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ExtractionRunDetailResponse(ExtractionRunSummary):
    raw_extracted_text: str | None
    page_summaries: list[ExtractionPageSummary]
    fields: list[ExtractedFieldPublic]
    line_items: list[ExtractedLineItemPublic]
    review_events: list[ExtractionReviewEventPublic]


class ExtractionRunListResponse(BaseModel):
    document_id: str
    runs: list[ExtractionRunSummary]
