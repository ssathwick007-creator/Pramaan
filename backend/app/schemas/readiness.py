from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.agent import (
    AgentActionRecommendation,
    AgentFindingInterpretation,
    AgentHumanCorrectedFieldItem,
    AgentMissingEvidenceItem,
    AgentQuantityReconciliation,
    AgentSourceCitation,
    AgentUncertainFieldItem,
)

ReadinessStatus = Literal[
    "READY_FOR_REVIEW",
    "ACTION_REQUIRED",
    "INSUFFICIENT_INFORMATION",
]


class ReadinessRuleCheck(BaseModel):
    rule_id: str
    label: str
    passed: bool
    severity: Literal["pass", "action", "insufficient"]
    detail: str


class DocumentCompletenessItem(BaseModel):
    category: Literal[
        "purchase_order",
        "tax_invoice",
        "delivery_challan",
        "goods_receipt_note",
        "other",
    ]
    label: str
    required_for_readiness: bool
    uploaded_count: int
    completed_extraction_count: int
    failed_extraction_count: int
    pending_extraction_count: int
    status: Literal["complete", "incomplete", "failed", "missing", "optional_empty"]
    document_ids: list[str] = Field(default_factory=list)
    document_titles: list[str] = Field(default_factory=list)
    primary_review_url: str | None = None


class ReadinessFinancialSummary(BaseModel):
    currency: str
    claimed_amount: str
    po_documented_total: str | None = None
    invoice_documented_total: str | None = None
    po_vs_invoice_consistent: bool | None = None
    ordered_vs_billed_consistent: bool | None = None


class ReadinessVerificationFreshness(BaseModel):
    has_verification_run: bool
    verification_run_id: str | None = None
    verification_overall_status: str | None = None
    verification_completed_at: datetime | None = None
    is_stale: bool
    freshness_label: str
    freshness_reason: str


class ReadinessAssessmentSummary(BaseModel):
    id: str
    transaction_id: str
    readiness_status: ReadinessStatus
    headline: str
    explanation: str
    verification_run_id: str | None = None
    verification_overall_status: str | None = None
    verification_is_stale: bool
    documents_present_count: int
    missing_evidence_count: int
    discrepancy_count: int
    uncertain_count: int
    action_count: int
    assessed_by_name: str
    created_at: datetime


class TransactionReadinessResponse(BaseModel):
    transaction_id: str
    transaction_code: str
    transaction_title: str
    transaction_status: str
    buyer_name: str
    supplier_name: str

    readiness_status: ReadinessStatus
    headline: str
    explanation: str
    non_approval_disclaimer: str

    assessed_at: datetime
    verification_freshness: ReadinessVerificationFreshness

    supporting_evidence: list[str] = Field(default_factory=list)
    outstanding_issues: list[str] = Field(default_factory=list)
    rule_checks: list[ReadinessRuleCheck] = Field(default_factory=list)
    document_completeness: list[DocumentCompletenessItem] = Field(default_factory=list)

    quantity_reconciliation: AgentQuantityReconciliation
    financial_summary: ReadinessFinancialSummary

    confirmed_discrepancies: list[AgentFindingInterpretation] = Field(default_factory=list)
    missing_evidence: list[AgentMissingEvidenceItem] = Field(default_factory=list)
    uncertain_information: list[AgentUncertainFieldItem] = Field(default_factory=list)
    human_corrected_fields: list[AgentHumanCorrectedFieldItem] = Field(default_factory=list)

    required_corrective_actions: list[AgentActionRecommendation] = Field(default_factory=list)
    source_references: list[AgentSourceCitation] = Field(default_factory=list)

    missing_evidence_count: int
    discrepancy_count: int
    uncertain_count: int
    human_corrected_count: int

    latest_recorded_assessment: ReadinessAssessmentSummary | None = None
    assessment_history: list[ReadinessAssessmentSummary] = Field(default_factory=list)


class ReadinessOverviewItem(BaseModel):
    transaction_id: str
    transaction_code: str
    transaction_title: str
    buyer_name: str
    claimed_amount: str
    currency: str
    transaction_status: str
    readiness_status: ReadinessStatus
    headline: str
    verification_is_stale: bool
    has_verification_run: bool
    documents_count: int
    missing_evidence_count: int
    discrepancy_count: int
    uncertain_count: int
    assessed_at: datetime
    latest_recorded_at: datetime | None = None


class ReadinessOverviewResponse(BaseModel):
    items: list[ReadinessOverviewItem] = Field(default_factory=list)
    total_transactions: int
    ready_for_review_count: int
    action_required_count: int
    insufficient_information_count: int
    stale_count: int
    generated_at: datetime
