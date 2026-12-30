from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

RiskRadarCategoryKey = Literal[
    "missing_documents",
    "quantity_mismatch",
    "price_amount_mismatch",
    "tax_inconsistency",
    "identity_mismatch",
    "date_chronology",
    "uncertain_extraction",
    "unresolved_verification",
]

RiskSeverity = Literal["critical", "high", "medium", "low"]


class EvidenceMapDocItem(BaseModel):
    document_id: str
    title: str
    filename: str
    extraction_status: str | None = None
    review_status: str | None = None
    confidence: float | None = None
    version_number: int = 1


class EvidenceMapNode(BaseModel):
    stage_key: Literal[
        "purchase_order",
        "tax_invoice",
        "delivery_challan",
        "goods_receipt_note",
    ]
    label: str
    status: Literal["verified", "mismatch", "warning", "missing", "unextracted", "unverified"]
    document_count: int = 0
    extracted_count: int = 0
    open_issues_count: int = 0
    document_number: str | None = None
    document_date: str | None = None
    reference_number: str | None = None
    party_name: str | None = None
    grand_total: str | None = None
    line_item_count: int = 0
    documents: list[EvidenceMapDocItem] = Field(default_factory=list)


class EvidenceMapFindingRef(BaseModel):
    rule_code: str
    status: str
    severity: str
    title: str
    expected_value: str | None = None
    actual_value: str | None = None
    explanation: str
    recommended_action: str


class EvidenceMapEdge(BaseModel):
    edge_id: str
    source_stage: str
    target_stage: str
    label: str
    status: Literal["verified", "mismatch", "warning", "missing", "unverified"]
    shared_identifiers: list[str] = Field(default_factory=list)
    comparison_summary: str
    left_doc_id: str | None = None
    right_doc_id: str | None = None
    findings: list[EvidenceMapFindingRef] = Field(default_factory=list)


class EvidenceRelationshipMapResponse(BaseModel):
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    claimed_amount: str
    currency: str
    po_number: str
    invoice_number: str
    latest_verification_status: str | None = None
    verification_is_stale: bool = False
    summary_headline: str
    nodes: list[EvidenceMapNode]
    edges: list[EvidenceMapEdge]


class DocumentComparisonOption(BaseModel):
    document_id: str
    category: str
    category_label: str
    title: str
    original_filename: str
    extraction_status: str | None = None
    review_status: str | None = None
    overall_confidence: float | None = None


class DocumentComparisonSide(BaseModel):
    value: str | None = None
    confidence: float | None = None
    review_status: str | None = None
    source_page: int | None = None
    is_uncertain: bool = False


class DocumentComparisonFieldRow(BaseModel):
    field_key: str
    field_label: str
    status: Literal[
        "match",
        "mismatch",
        "missing_left",
        "missing_right",
        "both_missing",
        "uncertain",
    ]
    left: DocumentComparisonSide
    right: DocumentComparisonSide
    note: str | None = None


class DocumentComparisonLineRow(BaseModel):
    line_key: str
    product_code: str | None = None
    description: str | None = None
    left_qty: str | None = None
    left_unit_price: str | None = None
    left_amount: str | None = None
    right_qty: str | None = None
    right_unit_price: str | None = None
    right_amount: str | None = None
    status: Literal["match", "mismatch", "missing_left", "missing_right", "uncertain"]
    note: str | None = None


class DocumentComparisonResponse(BaseModel):
    transaction_id: str
    transaction_code: str
    available_documents: list[DocumentComparisonOption]
    left_document: DocumentComparisonOption | None = None
    right_document: DocumentComparisonOption | None = None
    summary: str
    matched_fields_count: int = 0
    mismatched_fields_count: int = 0
    missing_fields_count: int = 0
    uncertain_fields_count: int = 0
    field_rows: list[DocumentComparisonFieldRow] = Field(default_factory=list)
    line_rows: list[DocumentComparisonLineRow] = Field(default_factory=list)


class RiskRadarCategorySummary(BaseModel):
    category: RiskRadarCategoryKey
    label: str
    issue_count: int
    affected_transactions_count: int
    highest_severity: RiskSeverity


class RiskRadarFindingItem(BaseModel):
    risk_id: str
    category: RiskRadarCategoryKey
    category_label: str
    severity: RiskSeverity
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    claimed_amount: str
    currency: str
    title: str
    evidence_detail: str
    suggested_resolution: str
    target_url: str


class PaymentDelayBlockerItem(BaseModel):
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    claimed_amount: str
    currency: str
    payment_due_date: str | None = None
    days_past_due: int = 0
    pending_followups_count: int = 0
    overdue_followups_count: int = 0
    discrepancy_count: int = 0
    missing_docs_count: int = 0
    uncertain_count: int = 0
    severity: RiskSeverity
    blocker_reasons: list[str] = Field(default_factory=list)
    explanation: str
    recommended_action: str
    target_url: str


class RiskRadarResponse(BaseModel):
    total_open_transactions: int
    transactions_at_risk: int
    total_risk_signals: int
    critical_or_high_count: int
    overdue_claims_count: int
    category_breakdown: list[RiskRadarCategorySummary] = Field(default_factory=list)
    risk_items: list[RiskRadarFindingItem] = Field(default_factory=list)
    payment_delay_blockers: list[PaymentDelayBlockerItem] = Field(default_factory=list)
    generated_at: datetime
    disclaimer: str
