from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

VerificationOverallStatus = Literal[
    "verified",
    "attention_required",
    "mismatch_detected",
    "incomplete",
]
FindingStatus = Literal["pass", "warning", "fail", "missing", "uncertain"]
FindingSeverity = Literal["info", "low", "medium", "high", "critical"]
FindingType = Literal[
    "completeness",
    "reference_match",
    "identity_match",
    "arithmetic_check",
    "amount_match",
    "line_pricing",
    "partial_delivery",
    "delivery_match",
    "grn_receipt",
    "sequence_check",
    "uncertain_extraction",
    "missing_evidence",
]
LineMatchStatus = Literal["matched", "mismatch", "partial", "missing", "uncertain"]


class AffectedDocumentRef(BaseModel):
    """Exact document, extraction run, page, and field citation for a finding."""

    document_id: str | None = None
    title: str
    category: str
    version_number: int | None = None
    extraction_run_id: str | None = None
    source_page: int | None = None
    field_key: str | None = None
    field_label: str | None = None


class VerificationFindingPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    rule_code: str
    finding_type: str
    severity: FindingSeverity
    status: FindingStatus
    title: str
    expected_value: str | None
    actual_value: str | None
    variance_amount: str | None
    affected_documents: list[AffectedDocumentRef]
    explanation: str
    recommended_action: str
    display_order: int


class VerificationLineComparisonPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    line_key: str
    product_code: str | None
    description: str | None
    po_qty: str | None
    po_unit_price: str | None
    po_amount: str | None
    invoiced_qty: str | None
    invoiced_unit_price: str | None
    invoiced_amount: str | None
    cumulative_delivered_qty: str | None
    grn_received_qty: str | None
    match_status: LineMatchStatus
    notes: str | None
    source_refs: list[AffectedDocumentRef]
    display_order: int


class VerificationRunSummary(BaseModel):
    id: str
    transaction_id: str
    overall_status: VerificationOverallStatus
    total_rules_checked: int
    passed_count: int
    warning_count: int
    failed_count: int
    missing_count: int
    uncertain_count: int
    is_stale: bool
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime


class VerificationRunDetailResponse(VerificationRunSummary):
    findings: list[VerificationFindingPublic]
    line_comparisons: list[VerificationLineComparisonPublic]


class VerificationRunListResponse(BaseModel):
    transaction_id: str
    runs: list[VerificationRunSummary]


class VerificationOverviewItem(BaseModel):
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    claimed_amount: str
    currency: str
    transaction_status: str
    document_count: int
    extracted_document_count: int
    latest_run: VerificationRunSummary | None


class VerificationOverviewResponse(BaseModel):
    items: list[VerificationOverviewItem]
    total_transactions: int
    verified_count: int
    attention_count: int
    mismatch_count: int
    unverified_count: int
