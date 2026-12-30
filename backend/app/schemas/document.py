from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

DocumentCategory = Literal[
    "purchase_order",
    "tax_invoice",
    "delivery_challan",
    "goods_receipt_note",
    "other",
]

DocumentStatus = Literal[
    "uploaded",
    "processing",
    "extracted",
    "needs_review",
    "reviewed",
    "extraction_failed",
    "replaced",
    "archived",
]

DOCUMENT_CATEGORY_LABELS: dict[str, str] = {
    "purchase_order": "Purchase Order",
    "tax_invoice": "Tax Invoice",
    "delivery_challan": "Delivery Challan",
    "goods_receipt_note": "Goods Receipt Note",
    "other": "Supporting Document",
}


class DocumentVersionPublic(BaseModel):
    """Immutable version history entry exposed to authenticated business members."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    version_number: int
    original_filename: str
    detected_mime_type: str
    file_size_bytes: int
    sha256_hash: str
    replace_reason: str | None = None
    uploaded_by_name: str
    created_at: datetime


class DocumentActivityPublic(BaseModel):
    """Audit event projection for a document."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    action: str
    summary: str
    actor_name_snapshot: str
    metadata_json: dict[str, Any] | None = None
    created_at: datetime


class DocumentQualityAssessment(BaseModel):
    """Deterministic document quality & completeness signal derived from extraction & integrity records."""

    grade: Literal["good", "needs_review", "low_quality", "failed", "pending"]
    reasons: list[str] = Field(default_factory=list)
    missing_mandatory_count: int = 0
    low_confidence_count: int = 0
    duplicate_in_other_transaction: bool = False
    duplicate_transaction_code: str | None = None
    reupload_recommended: bool = False


class DocumentSummary(BaseModel):
    """Public document metadata projection without physical storage paths."""

    id: str
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    category: DocumentCategory
    document_status: DocumentStatus
    title: str
    notes: str | None
    current_version_number: int
    original_filename: str
    detected_mime_type: str
    file_size_bytes: int
    sha256_hash: str
    uploaded_by_name: str | None
    latest_extraction_run_id: str | None = None
    latest_extraction_status: str | None = None
    latest_extraction_review_status: str | None = None
    latest_extraction_confidence: float | None = None
    verification_status: str | None = None
    quality_assessment: DocumentQualityAssessment | None = None
    created_at: datetime
    updated_at: datetime


class DocumentDetailResponse(DocumentSummary):
    """Full document metadata including version history and audit activity."""

    versions: list[DocumentVersionPublic]
    activities: list[DocumentActivityPublic]


class DocumentCategoryCounts(BaseModel):
    """Active document counts grouped by evidence category."""

    all: int
    purchase_order: int
    tax_invoice: int
    delivery_challan: int
    goods_receipt_note: int
    other: int


class DocumentListResponse(BaseModel):
    """Paginated document list response scoped to a business or transaction."""

    items: list[DocumentSummary]
    total: int
    page: int
    page_size: int
    total_pages: int
    category_counts: DocumentCategoryCounts
    max_file_size_bytes: int = Field(gt=0)


class DocumentDeleteResponse(BaseModel):
    """Confirmation payload returned when a document is removed."""

    id: str
    transaction_id: str
    deleted: bool
    message: str
