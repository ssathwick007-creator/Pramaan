from __future__ import annotations

from dataclasses import dataclass

from app.schemas.agent import (
    AgentFindingInterpretation,
    AgentMissingEvidenceItem,
    AgentQuantityReconciliation,
    AgentUncertainFieldItem,
)
from app.schemas.readiness import (
    DocumentCompletenessItem,
    ReadinessFinancialSummary,
    ReadinessRuleCheck,
    ReadinessStatus,
    ReadinessVerificationFreshness,
)

NON_APPROVAL_DISCLAIMER = (
    "Deterministic readiness reflects documented evidence completeness and rule consistency only. "
    "It does not represent payment approval, payment eligibility, or a guarantee of buyer settlement."
)

_PO_INV_RULE_CODES = {
    "PO_INV_REFERENCE_MATCH",
    "INV_ARITHMETIC_CHECK",
    "INV_VS_CLAIMED_AMOUNT",
    "INV_VS_PO_AMOUNT",
    "PO_VS_INV_LINE_PRICING",
    "SUPPLIER_IDENTITY_MATCH",
    "BUYER_IDENTITY_MATCH",
    "CHRONOLOGY_PO_VS_INVOICE",
}

_DELIVERY_GRN_RULE_CODES = {
    "CUMULATIVE_DELIVERY_VS_PO",
    "CHALLAN_VS_GRN_RECEIPT",
}


@dataclass(frozen=True)
class ReadinessEvaluationInput:
    transaction_code: str
    documents_total: int
    document_completeness: list[DocumentCompletenessItem]
    freshness: ReadinessVerificationFreshness
    quantity_reconciliation: AgentQuantityReconciliation
    financial_summary: ReadinessFinancialSummary
    confirmed_discrepancies: list[AgentFindingInterpretation]
    missing_evidence: list[AgentMissingEvidenceItem]
    uncertain_information: list[AgentUncertainFieldItem]
    missing_findings_count: int
    uncertain_findings_count: int
    human_corrected_count: int
    failed_extraction_docs_count: int
    pending_extraction_docs_count: int


@dataclass(frozen=True)
class ReadinessEvaluationOutput:
    readiness_status: ReadinessStatus
    headline: str
    explanation: str
    rule_checks: list[ReadinessRuleCheck]
    supporting_evidence: list[str]
    outstanding_issues: list[str]


def evaluate_transaction_readiness(
    data: ReadinessEvaluationInput,
) -> ReadinessEvaluationOutput:
    """
    Deterministically classify transaction evidence readiness into:
      - READY_FOR_REVIEW
      - ACTION_REQUIRED
      - INSUFFICIENT_INFORMATION

    Never assumes missing quantities are zero, never labels missing evidence as fraud,
    and never implies payment approval or settlement guarantee.
    """
    missing_core = [
        c
        for c in data.document_completeness
        if c.required_for_readiness and c.uploaded_count == 0
    ]
    extracted_core = [
        c
        for c in data.document_completeness
        if c.required_for_readiness and c.completed_extraction_count > 0
    ]

    # Gate 1: Core trade document presence
    if len(missing_core) == 0:
        gate_core = ReadinessRuleCheck(
            rule_id="CORE_DOCUMENT_COMPLETENESS",
            label="Core trade documents uploaded (PO, Invoice, Challan, GRN)",
            passed=True,
            severity="pass",
            detail="All four core evidence categories have at least one active document.",
        )
    else:
        missing_names = ", ".join(c.label for c in missing_core)
        gate_core = ReadinessRuleCheck(
            rule_id="CORE_DOCUMENT_COMPLETENESS",
            label="Core trade documents uploaded (PO, Invoice, Challan, GRN)",
            passed=False,
            severity="insufficient",
            detail=f"Missing required document category/categories: {missing_names}.",
        )

    # Gate 2: Extraction completion across uploaded files
    if data.failed_extraction_docs_count > 0:
        gate_extract = ReadinessRuleCheck(
            rule_id="STRUCTURED_EXTRACTION_HEALTH",
            label="Structured extraction completed without errors",
            passed=False,
            severity="action",
            detail=f"{data.failed_extraction_docs_count} document(s) failed extraction and require reprocessing or replacement.",
        )
    elif data.documents_total == 0:
        gate_extract = ReadinessRuleCheck(
            rule_id="STRUCTURED_EXTRACTION_HEALTH",
            label="Structured extraction completed without errors",
            passed=False,
            severity="insufficient",
            detail="No documents uploaded yet; extraction cannot run.",
        )
    elif data.pending_extraction_docs_count > 0:
        gate_extract = ReadinessRuleCheck(
            rule_id="STRUCTURED_EXTRACTION_HEALTH",
            label="Structured extraction completed without errors",
            passed=False,
            severity="insufficient",
            detail=f"{data.pending_extraction_docs_count} uploaded document(s) still await completed extraction.",
        )
    else:
        gate_extract = ReadinessRuleCheck(
            rule_id="STRUCTURED_EXTRACTION_HEALTH",
            label="Structured extraction completed without errors",
            passed=True,
            severity="pass",
            detail=f"All {data.documents_total} uploaded document(s) completed structured extraction.",
        )

    # Gate 3: Uncertain / low-confidence / rejected fields requiring human review
    total_uncertain = max(len(data.uncertain_information), data.uncertain_findings_count)
    if total_uncertain > 0:
        gate_uncertain = ReadinessRuleCheck(
            rule_id="HUMAN_CONFIDENCE_REVIEW",
            label="Extracted fields meet confidence or human review threshold",
            passed=False,
            severity="action",
            detail=f"{total_uncertain} uncertain or rejected extraction item(s) require human confirmation.",
        )
    elif data.documents_total == 0 or data.pending_extraction_docs_count == data.documents_total:
        gate_uncertain = ReadinessRuleCheck(
            rule_id="HUMAN_CONFIDENCE_REVIEW",
            label="Extracted fields meet confidence or human review threshold",
            passed=False,
            severity="insufficient",
            detail="Awaiting extracted documents before confidence review can complete.",
        )
    else:
        note = (
            f"Includes {data.human_corrected_count} human-confirmed correction(s)."
            if data.human_corrected_count > 0
            else "All extracted fields meet confidence criteria."
        )
        gate_uncertain = ReadinessRuleCheck(
            rule_id="HUMAN_CONFIDENCE_REVIEW",
            label="Extracted fields meet confidence or human review threshold",
            passed=True,
            severity="pass",
            detail=note,
        )

    # Gate 4: Verification freshness
    if not data.freshness.has_verification_run:
        gate_freshness = ReadinessRuleCheck(
            rule_id="VERIFICATION_FRESHNESS",
            label="Deterministic cross-document verification current",
            passed=False,
            severity="insufficient",
            detail="Cross-document verification has not been executed yet.",
        )
    elif data.freshness.is_stale:
        gate_freshness = ReadinessRuleCheck(
            rule_id="VERIFICATION_FRESHNESS",
            label="Deterministic cross-document verification current",
            passed=False,
            severity="action",
            detail=data.freshness.freshness_reason,
        )
    else:
        gate_freshness = ReadinessRuleCheck(
            rule_id="VERIFICATION_FRESHNESS",
            label="Deterministic cross-document verification current",
            passed=True,
            severity="pass",
            detail="Latest verification run matches active document versions and human corrections.",
        )

    # Gate 5: PO vs Tax Invoice consistency
    po_inv_issues = [
        d for d in data.confirmed_discrepancies if d.rule_code in _PO_INV_RULE_CODES
    ]
    po_ready = any(
        c.category == "purchase_order" and c.completed_extraction_count > 0
        for c in data.document_completeness
    )
    inv_ready = any(
        c.category == "tax_invoice" and c.completed_extraction_count > 0
        for c in data.document_completeness
    )
    if po_inv_issues:
        gate_po_inv = ReadinessRuleCheck(
            rule_id="PO_INVOICE_CONSISTENCY",
            label="PO vs Tax Invoice references, pricing, and totals consistent",
            passed=False,
            severity="action",
            detail=f"{len(po_inv_issues)} PO/Invoice consistency finding(s): {po_inv_issues[0].title}.",
        )
    elif not (po_ready and inv_ready and data.freshness.has_verification_run):
        gate_po_inv = ReadinessRuleCheck(
            rule_id="PO_INVOICE_CONSISTENCY",
            label="PO vs Tax Invoice references, pricing, and totals consistent",
            passed=False,
            severity="insufficient",
            detail="Requires extracted Purchase Order, extracted Tax Invoice, and executed verification.",
        )
    else:
        gate_po_inv = ReadinessRuleCheck(
            rule_id="PO_INVOICE_CONSISTENCY",
            label="PO vs Tax Invoice references, pricing, and totals consistent",
            passed=True,
            severity="pass",
            detail="PO reference, billing totals, and line pricing reconcile cleanly.",
        )

    # Gate 6: Delivery Challan cumulative dispatch & GRN receipt
    del_grn_issues = [
        d for d in data.confirmed_discrepancies if d.rule_code in _DELIVERY_GRN_RULE_CODES
    ]
    dc_ready = any(
        c.category == "delivery_challan" and c.completed_extraction_count > 0
        for c in data.document_completeness
    )
    grn_ready = any(
        c.category == "goods_receipt_note" and c.completed_extraction_count > 0
        for c in data.document_completeness
    )
    if del_grn_issues:
        gate_del_grn = ReadinessRuleCheck(
            rule_id="DELIVERY_AND_GRN_RECONCILIATION",
            label="Cumulative Delivery Challans and GRN reconcile with PO",
            passed=False,
            severity="action",
            detail=f"{len(del_grn_issues)} delivery/receipt finding(s): {del_grn_issues[0].title}.",
        )
    elif not (dc_ready and grn_ready and data.freshness.has_verification_run):
        gate_del_grn = ReadinessRuleCheck(
            rule_id="DELIVERY_AND_GRN_RECONCILIATION",
            label="Cumulative Delivery Challans and GRN reconcile with PO",
            passed=False,
            severity="insufficient",
            detail="Requires extracted Delivery Challan(s), Goods Receipt Note, and executed verification.",
        )
    else:
        gate_del_grn = ReadinessRuleCheck(
            rule_id="DELIVERY_AND_GRN_RECONCILIATION",
            label="Cumulative Delivery Challans and GRN reconcile with PO",
            passed=True,
            severity="pass",
            detail="Cumulative dispatched quantities and buyer GRN receipt reconcile with ordered units.",
        )

    rule_checks = [
        gate_core,
        gate_extract,
        gate_uncertain,
        gate_freshness,
        gate_po_inv,
        gate_del_grn,
    ]

    # Deterministic classification decision
    has_confirmed_discrepancy = len(data.confirmed_discrepancies) > 0
    has_action_blocker = (
        has_confirmed_discrepancy
        or data.freshness.is_stale
        or data.failed_extraction_docs_count > 0
        or len(data.uncertain_information) > 0
        or data.uncertain_findings_count > 0
    )
    has_insufficient_foundation = (
        data.documents_total == 0
        or len(missing_core) > 0
        or data.pending_extraction_docs_count > 0
        or not data.freshness.has_verification_run
        or len(data.missing_evidence) > 0
        or data.missing_findings_count > 0
    )

    if has_action_blocker:
        readiness_status: ReadinessStatus = "ACTION_REQUIRED"
    elif has_insufficient_foundation:
        readiness_status = "INSUFFICIENT_INFORMATION"
    else:
        readiness_status = "READY_FOR_REVIEW"

    # Build transparent supporting evidence list
    supporting_evidence: list[str] = []
    if extracted_core:
        supporting_evidence.append(
            f"{len(extracted_core)} of 4 core trade document categories extracted ("
            + ", ".join(c.label for c in extracted_core)
            + ")."
        )
    qr = data.quantity_reconciliation
    if qr.ordered_total is not None or qr.invoiced_total is not None or qr.delivered_total is not None or qr.received_total is not None:
        parts = []
        if qr.ordered_total is not None:
            parts.append(f"Ordered: {qr.ordered_total}")
        if qr.invoiced_total is not None:
            parts.append(f"Invoiced: {qr.invoiced_total}")
        if qr.delivered_total is not None:
            parts.append(f"Dispatched: {qr.delivered_total}")
        if qr.received_total is not None:
            parts.append(f"GRN Received: {qr.received_total}")
        supporting_evidence.append("Documented quantities — " + " | ".join(parts) + ".")
    if data.human_corrected_count > 0:
        supporting_evidence.append(
            f"{data.human_corrected_count} human-corrected field(s) preserved and factored into rule checks."
        )
    if data.freshness.has_verification_run and not data.freshness.is_stale:
        supporting_evidence.append(
            f"Current deterministic verification status: {data.freshness.verification_overall_status or 'evaluated'}."
        )

    # Build outstanding issues list distinguishing mismatch vs missing vs uncertain
    outstanding_issues: list[str] = []
    if data.freshness.is_stale:
        outstanding_issues.append(
            "[STALE VERIFICATION] " + data.freshness.freshness_reason
        )
    for disc in data.confirmed_discrepancies:
        outstanding_issues.append(f"[CONFIRMED DISCREPANCY] {disc.title}: {disc.what_was_detected}")
    for unc in data.uncertain_information:
        outstanding_issues.append(
            f"[UNCERTAIN EXTRACTION] {unc.field_label} in {unc.document_name} requires human confirmation."
        )
    for miss in data.missing_evidence:
        outstanding_issues.append(f"[MISSING EVIDENCE] {miss.title}: {miss.missing_or_incomplete}")

    # Headline & clear plain-language explanation
    if readiness_status == "READY_FOR_REVIEW":
        headline = f"{data.transaction_code} evidence is complete, current, and consistent for human review."
        explanation = (
            "All required core trade documents (Purchase Order, Tax Invoice, Delivery Challan, and "
            "Goods Receipt Note) have completed extraction with zero low-confidence blockers, and "
            "the latest deterministic verification run passed on the current evidence snapshot."
        )
    elif readiness_status == "ACTION_REQUIRED":
        reasons: list[str] = []
        if data.confirmed_discrepancies:
            reasons.append(f"{len(data.confirmed_discrepancies)} confirmed verification discrepancy/discrepancies")
        if data.freshness.is_stale:
            reasons.append("stale verification results requiring re-run")
        if total_uncertain > 0:
            reasons.append(f"{total_uncertain} uncertain or rejected extraction item(s)")
        if data.failed_extraction_docs_count > 0:
            reasons.append(f"{data.failed_extraction_docs_count} failed extraction(s)")
        if missing_core:
            reasons.append(f"{len(missing_core)} missing core document category/categories")
        summary_phrase = ", ".join(reasons) if reasons else "open verification issues"
        headline = f"Action required on {data.transaction_code}: {summary_phrase}."
        explanation = (
            f"Deterministic checks identified {summary_phrase}. Review the highlighted discrepancies, "
            "uncertain extractions, or stale verification alerts before treating this claim dossier as ready for review."
        )
    else:
        if data.documents_total == 0:
            headline = f"Insufficient information: no trade documents uploaded for {data.transaction_code}."
            explanation = (
                "Upload at least the Purchase Order, Tax Invoice, Delivery Challan(s), and Goods Receipt Note, "
                "extract their fields, and run Cross-Document Verification to establish readiness."
            )
        else:
            gaps: list[str] = []
            if missing_core:
                gaps.append("missing " + ", ".join(c.label for c in missing_core))
            if data.pending_extraction_docs_count > 0:
                gaps.append(f"{data.pending_extraction_docs_count} document(s) pending extraction")
            if not data.freshness.has_verification_run:
                gaps.append("cross-document verification not yet executed")
            elif data.missing_findings_count > 0 or len(data.missing_evidence) > 0:
                gaps.append("incomplete required evidence fields")
            gap_phrase = "; ".join(gaps) if gaps else "incomplete supporting evidence"
            headline = f"Insufficient information for {data.transaction_code}: {gap_phrase}."
            explanation = (
                f"No confirmed mismatches were detected among available records, but readiness cannot be marked "
                f"complete due to: {gap_phrase}. Missing evidence is not treated as proof of error."
            )

    return ReadinessEvaluationOutput(
        readiness_status=readiness_status,
        headline=headline,
        explanation=explanation,
        rule_checks=rule_checks,
        supporting_evidence=supporting_evidence,
        outstanding_issues=outstanding_issues,
    )
