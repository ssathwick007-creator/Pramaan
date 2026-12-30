from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

AgentEvidenceStatus = Literal["grounded", "insufficient_evidence", "error"]
ValueOriginType = Literal[
    "confirmed_finding",
    "human_corrected",
    "uncertain_extraction",
    "extracted",
    "suggested_action",
]


class AgentSourceCitation(BaseModel):
    """Verified clickable citation pointing back to a real transaction document, page, or finding."""

    document_id: str | None = None
    document_name: str
    category: str
    page_number: int | None = None
    field_key: str | None = None
    field_label: str | None = None
    extracted_value: str | None = None
    value_origin: ValueOriginType = "extracted"
    finding_rule_code: str | None = None
    target_url: str | None = None


class AgentFindingInterpretation(BaseModel):
    """Deterministic explanation of a verification finding for the MSME supplier."""

    rule_code: str
    finding_type: str
    severity: str
    status: str
    title: str
    what_was_detected: str
    expected_value: str | None
    actual_value: str | None
    why_it_matters: str
    where_to_verify: str
    recommended_next_step: str
    citations: list[AgentSourceCitation] = Field(default_factory=list)


class AgentMissingEvidenceItem(BaseModel):
    """Structured missing, incomplete, or uncertain evidence brief."""

    issue_key: str
    title: str
    missing_or_incomplete: str
    why_required: str
    likely_document: str
    suggested_action: str
    requires_human_review: bool
    citations: list[AgentSourceCitation] = Field(default_factory=list)


class AgentUncertainFieldItem(BaseModel):
    """Uncertain or low-confidence extracted field pending human confirmation."""

    document_id: str
    document_name: str
    category: str
    field_key: str
    field_label: str
    extracted_value: str | None
    confidence: float | None
    source_page: int | None
    review_status: str
    target_url: str


class AgentHumanCorrectedFieldItem(BaseModel):
    """Field whose value was overridden by a human reviewer."""

    document_id: str
    document_name: str
    field_label: str
    original_ai_value: str | None
    corrected_value: str | None
    source_page: int | None
    target_url: str


class AgentActionRecommendation(BaseModel):
    """Prioritized corrective action with direct navigation link."""

    priority: Literal["high", "medium", "low"]
    title: str
    reason: str
    target_label: str
    target_url: str


class AgentDocumentSnapshot(BaseModel):
    document_id: str
    title: str
    category: str
    version_number: int
    extraction_status: str | None
    extraction_review_status: str | None
    overall_confidence: float | None
    review_url: str


class AgentQuantityReconciliation(BaseModel):
    """Documented unit totals across PO, Invoice, Delivery Challans, and GRN (null when missing)."""

    ordered_total: str | None = None
    invoiced_total: str | None = None
    delivered_total: str | None = None
    received_total: str | None = None
    delivery_gap: str | None = None
    receipt_gap: str | None = None


class AgentExecutiveBrief(BaseModel):
    """Structured executive brief explicitly separating facts, findings, and caveats."""

    headline: str
    verified_facts: list[str] = Field(default_factory=list)
    system_findings: list[str] = Field(default_factory=list)
    assumptions_and_caveats: list[str] = Field(default_factory=list)
    quantity_reconciliation: AgentQuantityReconciliation


class AgentSuggestionItem(BaseModel):
    id: str
    label: str
    question: str
    category: Literal["overview", "missing", "verification", "delivery", "correction"]


class AgentCategoryEvidenceStatus(BaseModel):
    """Per-category status summary for PO, Tax Invoice, Delivery Challan, and GRN."""

    category: Literal["purchase_order", "tax_invoice", "delivery_challan", "goods_receipt_note"]
    label: str
    upload_status: Literal["uploaded", "missing"]
    document_count: int = 0
    extraction_status: str | None = None
    verification_status: Literal["verified", "attention", "mismatch", "missing", "not_verified"]
    document_number: str | None = None
    document_date: str | None = None
    total_amount: str | None = None
    total_quantity: str | None = None
    outstanding_issues: list[str] = Field(default_factory=list)
    primary_document_id: str | None = None
    review_url: str | None = None
    upload_url: str


class AgentSummaryResponse(BaseModel):
    """Authoritative transaction context, gap analysis, and finding explanations."""

    transaction_id: str
    transaction_code: str
    transaction_title: str
    transaction_status: str
    buyer_name: str
    supplier_name: str
    claimed_amount: str
    currency: str

    documents_total: int
    documents_processing_count: int
    documents_failed_count: int
    documents: list[AgentDocumentSnapshot]
    category_statuses: list[AgentCategoryEvidenceStatus] = Field(default_factory=list)

    has_verification_run: bool
    verification_run_id: str | None
    verification_status: str | None
    verification_is_stale: bool
    open_findings_count: int
    readiness_status: str | None = None
    readiness_headline: str | None = None

    missing_evidence_items: list[AgentMissingEvidenceItem]
    finding_interpretations: list[AgentFindingInterpretation]
    verified_findings: list[AgentFindingInterpretation] = Field(default_factory=list)
    uncertain_fields: list[AgentUncertainFieldItem]
    human_corrected_fields: list[AgentHumanCorrectedFieldItem]
    recommended_actions: list[AgentActionRecommendation]
    evidence_brief: AgentExecutiveBrief
    suggestions: list[AgentSuggestionItem] = Field(default_factory=list)


class AgentSuggestionsResponse(BaseModel):
    transaction_id: str
    suggestions: list[AgentSuggestionItem]


class AgentChatRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1500)
    conversation_id: str | None = Field(default=None, max_length=36)
    new_conversation: bool = False
    force_refresh: bool = False

    @field_validator("question")
    @classmethod
    def clean_question(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Enter a clear question about this transaction's evidence.")
        return cleaned


class AgentInlineFindingCard(BaseModel):
    """Server-verified finding card attached to an Evidence Intelligence response."""

    rule_code: str
    finding_category: str = "Verification Check"
    title: str
    severity: str
    status: str
    source_document: str | None = None
    page_number: int | None = None
    field_label: str | None = None
    expected_value: str | None = None
    actual_value: str | None = None
    difference_identified: str | None = None
    explanation: str
    recommended_action: str
    target_url: str | None = None


class AgentTransactionSnapshot(BaseModel):
    """Deterministic transaction metadata attached to analytical agent reports."""

    transaction_code: str
    supplier_name: str
    buyer_name: str
    claimed_amount: str
    currency: str
    documents_count: int
    verification_status: str


class AgentDocumentAnalysisItem(BaseModel):
    """Deterministic document readiness row for each of the four core evidence types."""

    category: Literal["purchase_order", "tax_invoice", "delivery_challan", "goods_receipt_note"]
    label: str
    availability: Literal["Uploaded", "Missing"]
    extraction_status: str
    extracted_summary: str
    validation_result: str
    review_url: str | None = None


class AgentRiskAssessment(BaseModel):
    """Deterministic risk level and evidence-grounded rationale."""

    level: Literal["Critical", "High", "Medium", "Low"]
    rationale: str


AgentVerificationConclusion = Literal[
    "Verified",
    "Attention Required",
    "Mismatch Detected",
    "Incomplete Evidence",
    "Pending Verification",
]


class AgentComparisonRow(BaseModel):
    """Deterministic cross-document comparison row anchored to stored records."""

    dimension: str
    po_value: str | None = None
    invoice_value: str | None = None
    challan_value: str | None = None
    grn_value: str | None = None
    status: Literal["match", "mismatch", "warning", "missing", "uncertain"]


AgentReviewStatus = Literal["verified", "uncertain", "missing", "attention_required"]

AgentSectionKey = Literal[
    "executive_summary",
    "transaction_overview",
    "key_findings",
    "evidence_assessment",
    "discrepancies",
    "financial_impact",
    "risk_assessment",
    "recommended_actions",
    "supporting_evidence",
    "final_assessment",
    "limitations",
]


class AgentFinancialImpactItem(BaseModel):
    """Single deterministic monetary discrepancy or exposure line."""

    label: str
    expected_amount: str | None = None
    actual_amount: str | None = None
    difference_amount: str
    explanation: str


class AgentFinancialImpact(BaseModel):
    """Deterministic financial variance assessment computed from stored amounts only."""

    currency: str
    sufficient_evidence: bool
    total_monetary_variance: str | None = None
    summary: str
    items: list[AgentFinancialImpactItem] = Field(default_factory=list)


class AgentFinalAssessment(BaseModel):
    """Deterministic readiness assessment grounded strictly in verification rules."""

    classification: Literal["Verified", "Attention Required", "Incomplete Evidence"] = "Incomplete Evidence"
    readiness_status: str
    reason: str
    can_establish_readiness: bool = False


class AIAgentStructuredPayload(BaseModel):
    """Strict Pydantic schema enforced on Gemini agent outputs."""

    model_config = ConfigDict(extra="ignore")

    evidence_status: Literal["grounded", "insufficient_evidence"] = "grounded"
    response_mode: Literal["conversational", "analytical"] = "analytical"
    review_status: AgentReviewStatus | None = None
    include_comparison_table: bool = False
    answer: str = Field(min_length=1, max_length=4000)
    why_it_matters: str | None = Field(default=None, max_length=1500)
    verified_facts: list[str] = Field(default_factory=list)
    confirmed_findings_summary: list[str] = Field(default_factory=list)
    missing_or_uncertain_notes: list[str] = Field(default_factory=list)
    recommended_next_steps: list[str] = Field(default_factory=list)
    checklist_items: list[str] = Field(default_factory=list)
    cited_document_ids: list[str] = Field(default_factory=list)
    cited_finding_rule_codes: list[str] = Field(default_factory=list)
    relevant_sections: list[str] = Field(default_factory=list)
    cited_references: list[dict[str, Any]] = Field(default_factory=list)
    action_targets: list[dict[str, Any]] = Field(default_factory=list)
    caveat: str | None = None

    @field_validator("answer")
    @classmethod
    def clean_answer(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("AI response answer cannot be empty.")
        return cleaned


class AgentMessagePublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    role: Literal["user", "assistant"]
    content: str
    evidence_status: AgentEvidenceStatus | None = None
    response_mode: Literal["conversational", "analytical"] | None = None
    review_status: AgentReviewStatus | None = None
    stale_verification_flag: bool = False
    why_it_matters: str | None = None
    verified_facts: list[str] = Field(default_factory=list)
    confirmed_findings_summary: list[str] = Field(default_factory=list)
    missing_or_uncertain_notes: list[str] = Field(default_factory=list)
    recommended_next_steps: list[str] = Field(default_factory=list)
    checklist_items: list[str] = Field(default_factory=list)
    transaction_snapshot: AgentTransactionSnapshot | None = None
    document_analyses: list[AgentDocumentAnalysisItem] = Field(default_factory=list)
    financial_impact: AgentFinancialImpact | None = None
    risk_assessment: AgentRiskAssessment | None = None
    verification_conclusion: AgentVerificationConclusion | None = None
    comparison_rows: list[AgentComparisonRow] = Field(default_factory=list)
    finding_cards: list[AgentInlineFindingCard] = Field(default_factory=list)
    missing_evidence_details: list[AgentMissingEvidenceItem] = Field(default_factory=list)
    action_links: list[AgentActionRecommendation] = Field(default_factory=list)
    final_assessment: AgentFinalAssessment | None = None
    relevant_sections: list[str] = Field(default_factory=list)
    caveat: str | None = None
    citations: list[AgentSourceCitation] = Field(default_factory=list)
    ai_provider: str | None = None
    ai_model: str | None = None
    created_at: datetime


class AgentConversationPublic(BaseModel):
    id: str
    transaction_id: str
    title: str
    created_at: datetime
    updated_at: datetime
    messages: list[AgentMessagePublic]


class AgentConversationsResponse(BaseModel):
    transaction_id: str
    conversations: list[AgentConversationPublic]


class AgentChatResponse(BaseModel):
    conversation_id: str
    transaction_id: str
    user_message: AgentMessagePublic
    assistant_message: AgentMessagePublic
