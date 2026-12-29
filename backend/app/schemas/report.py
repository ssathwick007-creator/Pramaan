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
    AgentUncertainFieldItem,
)
from app.schemas.readiness import (
    DocumentCompletenessItem,
    ReadinessAssessmentSummary,
    ReadinessFinancialSummary,
    ReadinessRuleCheck,
    ReadinessStatus,
    ReadinessVerificationFreshness,
)


class ReportDocumentEntry(BaseModel):
    document_id: str
    title: str
    category: str
    version_number: int
    original_filename: str
    detected_mime_type: str
    file_size_bytes: int
    sha256_prefix: str
    extraction_status: str | None = None
    extraction_review_status: str | None = None
    overall_confidence: float | None = None
    uploaded_at: datetime


class ReportTimelineEvent(BaseModel):
    timestamp: datetime
    source: Literal["transaction", "document", "verification", "readiness"]
    event_type: str
    actor: str
    summary: str


class TransactionReportResponse(BaseModel):
    report_reference: str
    generated_at: datetime

    transaction_id: str
    transaction_code: str
    transaction_title: str
    transaction_status: str
    po_number: str
    po_date: str | None = None
    invoice_number: str
    invoice_date: str
    payment_due_date: str | None = None
    payment_terms: str | None = None

    supplier_name: str
    supplier_gstin: str | None = None
    supplier_address: str | None = None
    buyer_name: str
    buyer_gstin: str | None = None

    readiness_status: ReadinessStatus
    headline: str
    explanation: str
    non_approval_disclaimer: str

    verification_freshness: ReadinessVerificationFreshness
    rule_checks: list[ReadinessRuleCheck] = Field(default_factory=list)
    document_completeness: list[DocumentCompletenessItem] = Field(default_factory=list)
    quantity_reconciliation: AgentQuantityReconciliation
    financial_summary: ReadinessFinancialSummary

    documents: list[ReportDocumentEntry] = Field(default_factory=list)
    confirmed_discrepancies: list[AgentFindingInterpretation] = Field(default_factory=list)
    missing_evidence: list[AgentMissingEvidenceItem] = Field(default_factory=list)
    uncertain_information: list[AgentUncertainFieldItem] = Field(default_factory=list)
    human_corrected_fields: list[AgentHumanCorrectedFieldItem] = Field(default_factory=list)
    required_corrective_actions: list[AgentActionRecommendation] = Field(default_factory=list)
    assessment_history: list[ReadinessAssessmentSummary] = Field(default_factory=list)
    timeline: list[ReportTimelineEvent] = Field(default_factory=list)
