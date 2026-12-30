from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from urllib.parse import urlencode

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document
from app.models.extraction import DocumentExtractionRun, ExtractedField, ExtractedLineItem
from app.models.readiness import ReadinessAssessment
from app.models.transaction import Transaction, TransactionActivity
from app.models.verification import VerificationRun
from app.schemas.agent import (
    AgentActionRecommendation,
    AgentCategoryEvidenceStatus,
    AgentComparisonRow,
    AgentDocumentSnapshot,
    AgentExecutiveBrief,
    AgentFindingInterpretation,
    AgentHumanCorrectedFieldItem,
    AgentMissingEvidenceItem,
    AgentQuantityReconciliation,
    AgentSourceCitation,
    AgentSuggestionItem,
    AgentSuggestionsResponse,
    AgentSummaryResponse,
    AgentUncertainFieldItem,
)
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction
from app.services.verification_service import (
    _compute_is_stale,
    _load_active_txn_docs_and_runs,
)

_CORE_CATEGORY_META: list[tuple[str, str, str]] = [
    (
        "purchase_order",
        "Purchase Order",
        "Establishes authorized buyer item quantities, unit prices, and payment terms.",
    ),
    (
        "tax_invoice",
        "Tax Invoice",
        "Documents billed quantities, taxable value, GST components, and total claim amount.",
    ),
    (
        "delivery_challan",
        "Delivery Challan",
        "Proves physical dispatch quantities across one or more shipment batches.",
    ),
    (
        "goods_receipt_note",
        "Goods Receipt Note",
        "Records buyer acknowledgment and accepted delivery quantities upon receipt.",
    ),
]

_FINDING_WHY_IT_MATTERS: dict[str, str] = {
    "missing_evidence": "Missing primary trade documents prevent complete 3-way reconciliation of order, dispatch, receipt, and billing.",
    "reference_match": "Mismatched PO references across invoices often cause buyer accounts-payable teams to delay or reject settlement.",
    "identity_match": "Conflicting buyer or supplier GSTINs can create GST input-tax-credit blocks and payment disputes.",
    "arithmetic_check": "Arithmetic inconsistencies in taxable value, GST, or grand total trigger audit queries from buyer finance teams.",
    "arithmetic_error": "Arithmetic inconsistencies in taxable value, GST, or grand total trigger audit queries from buyer finance teams.",
    "amount_match": "Variances between claimed amount, invoice total, and PO limit require clear documentation or PO amendment proof.",
    "line_pricing": "Line-level rate or SKU discrepancies between PO and Tax Invoice lead to short-payments or invoice rejections.",
    "partial_delivery": "Partial dispatch across challans means documented deliveries do not yet account for the full PO quantity.",
    "delivery_match": "Dispatched quantities exceeding PO limits require buyer amendment evidence before full payment clearance.",
    "grn_receipt": "Differences between delivered challan quantities and buyer GRN receipt quantities typically result in short-settlement unless clarified.",
    "sequence_check": "Out-of-order dates between PO, dispatch, receipt, and billing raise compliance review flags.",
    "uncertain_extraction": "Low-confidence OCR or unextracted documents cannot be safely relied upon without human confirmation.",
}


def _dec_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


@dataclass
class AuthoritativeTransactionContext:
    """Trusted server-side evidence context assembled strictly after business/transaction auth."""

    txn: Transaction
    docs: list[Document]
    latest_runs_by_doc: dict[str, DocumentExtractionRun]
    latest_verification: VerificationRun | None
    verification_is_stale: bool
    summary: AgentSummaryResponse
    suggestions: AgentSuggestionsResponse
    valid_doc_map: dict[str, dict[str, Any]]
    valid_rule_codes: set[str]
    findings_by_rule: dict[str, AgentFindingInterpretation]
    comparison_rows: list[AgentComparisonRow]
    llm_context: dict[str, Any]


def _doc_review_url(
    document_id: str,
    *,
    page: int | None = None,
    field_key: str | None = None,
) -> str:
    params: dict[str, str] = {}
    if page is not None and page >= 1:
        params["page"] = str(page)
    if field_key:
        params["field"] = field_key
    base = f"/documents/{document_id}/review"
    return f"{base}?{urlencode(params)}" if params else base


def _txn_url(transaction_id: str) -> str:
    return f"/transactions/{transaction_id}"


def _build_executive_brief(
    txn: Transaction,
    docs: list[Document],
    latest_runs_by_doc: dict[str, DocumentExtractionRun],
    latest_verification: VerificationRun | None,
    verification_is_stale: bool,
    missing_evidence_items: list[AgentMissingEvidenceItem],
    finding_interpretations: list[AgentFindingInterpretation],
    uncertain_fields: list[AgentUncertainFieldItem],
    human_corrected_fields: list[AgentHumanCorrectedFieldItem],
) -> AgentExecutiveBrief:
    ordered_total: Decimal | None = None
    invoiced_total: Decimal | None = None
    delivered_total: Decimal | None = None
    received_total: Decimal | None = None

    if latest_verification is not None and latest_verification.line_comparisons:
        po_vals = [lc.po_qty for lc in latest_verification.line_comparisons if lc.po_qty is not None]
        inv_vals = [lc.invoiced_qty for lc in latest_verification.line_comparisons if lc.invoiced_qty is not None]
        del_vals = [
            lc.cumulative_delivered_qty
            for lc in latest_verification.line_comparisons
            if lc.cumulative_delivered_qty is not None
        ]
        rec_vals = [
            lc.grn_received_qty
            for lc in latest_verification.line_comparisons
            if lc.grn_received_qty is not None
        ]
        if po_vals:
            ordered_total = sum(po_vals, Decimal("0"))
        if inv_vals:
            invoiced_total = sum(inv_vals, Decimal("0"))
        if del_vals:
            delivered_total = sum(del_vals, Decimal("0"))
        if rec_vals:
            received_total = sum(rec_vals, Decimal("0"))
    else:
        for doc in docs:
            ext_run = latest_runs_by_doc.get(doc.id)
            if ext_run is None or ext_run.processing_status != "completed":
                continue
            if doc.category == "purchase_order":
                vals = [li.quantity for li in ext_run.line_items if li.quantity is not None]
                if vals:
                    ordered_total = (ordered_total or Decimal("0")) + sum(vals, Decimal("0"))
            elif doc.category == "tax_invoice":
                vals = [li.quantity for li in ext_run.line_items if li.quantity is not None]
                if vals:
                    invoiced_total = (invoiced_total or Decimal("0")) + sum(vals, Decimal("0"))
            elif doc.category == "delivery_challan":
                vals = [
                    (li.delivered_quantity if li.delivered_quantity is not None else li.quantity)
                    for li in ext_run.line_items
                ]
                non_null = [v for v in vals if v is not None]
                if non_null:
                    delivered_total = (delivered_total or Decimal("0")) + sum(non_null, Decimal("0"))
            elif doc.category == "goods_receipt_note":
                vals = [
                    (li.received_quantity if li.received_quantity is not None else li.quantity)
                    for li in ext_run.line_items
                ]
                non_null = [v for v in vals if v is not None]
                if non_null:
                    received_total = (received_total or Decimal("0")) + sum(non_null, Decimal("0"))

    delivery_gap = (
        ordered_total - delivered_total
        if ordered_total is not None and delivered_total is not None
        else None
    )
    receipt_gap = (
        delivered_total - received_total
        if delivered_total is not None and received_total is not None
        else None
    )

    verified_facts: list[str] = [
        f"Transaction {txn.transaction_code} claims {txn.currency} {_dec_str(txn.claimed_amount)} against PO {txn.po_number}.",
    ]
    if ordered_total is not None:
        verified_facts.append(f"Purchase Order records {_dec_str(ordered_total)} total unit(s).")
    if invoiced_total is not None:
        verified_facts.append(f"Tax Invoice records {_dec_str(invoiced_total)} billed unit(s).")
    if delivered_total is not None:
        dc_count = sum(1 for d in docs if d.category == "delivery_challan")
        verified_facts.append(
            f"{dc_count} Delivery Challan(s) document {_dec_str(delivered_total)} cumulative dispatched unit(s)."
        )
    if received_total is not None:
        verified_facts.append(f"Goods Receipt Note records {_dec_str(received_total)} accepted unit(s).")
    if human_corrected_fields:
        verified_facts.append(
            f"{len(human_corrected_fields)} extracted field(s) carry human-verified corrections."
        )

    system_findings: list[str] = []
    if latest_verification is None:
        system_findings.append("Deterministic Cross-Document Verification has not been executed yet.")
    else:
        for interp in finding_interpretations[:5]:
            system_findings.append(f"[{interp.status.upper()}] {interp.title}: {interp.what_was_detected}")
        if not system_findings:
            system_findings.append("All executed cross-document verification rules passed cleanly.")

    assumptions_and_caveats: list[str] = [
        "Evidence gaps or quantity differences do not constitute fraud or automatic payment rejection; human review decides next steps.",
    ]
    if verification_is_stale:
        assumptions_and_caveats.insert(
            0,
            "Latest verification run is stale because documents or human corrections changed afterward.",
        )
    if uncertain_fields:
        assumptions_and_caveats.append(
            f"{len(uncertain_fields)} extracted field(s) have low confidence and are excluded from confirmed mismatch calls until reviewed."
        )
    if delivery_gap is not None and delivery_gap > Decimal("0"):
        assumptions_and_caveats.append(
            f"{_dec_str(delivery_gap)} unit(s) remain unaccounted for in currently uploaded Delivery Challans."
        )

    if not docs:
        headline = f"No documents uploaded yet for {txn.transaction_code}."
    elif latest_verification is None:
        headline = f"{len(docs)} document(s) attached; run Cross-Document Verification to reconcile evidence."
    elif verification_is_stale:
        headline = "Evidence updated since latest verification — re-run checks to refresh findings."
    elif delivery_gap is not None and delivery_gap > Decimal("0"):
        headline = f"{_dec_str(delivery_gap)} unit(s) unaccounted in delivery challans; {len(missing_evidence_items)} evidence gap(s)."
    elif finding_interpretations:
        headline = f"{len(finding_interpretations)} open verification finding(s) require attention."
    else:
        headline = "Attached trade documents reconcile cleanly with zero unresolved verification findings."

    return AgentExecutiveBrief(
        headline=headline,
        verified_facts=verified_facts,
        system_findings=system_findings,
        assumptions_and_caveats=assumptions_and_caveats,
        quantity_reconciliation=AgentQuantityReconciliation(
            ordered_total=_dec_str(ordered_total),
            invoiced_total=_dec_str(invoiced_total),
            delivered_total=_dec_str(delivered_total),
            received_total=_dec_str(received_total),
            delivery_gap=_dec_str(delivery_gap),
            receipt_gap=_dec_str(receipt_gap),
        ),
    )


def build_transaction_agent_context(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    *,
    preloaded: tuple[
        Transaction,
        list[Document],
        dict[str, DocumentExtractionRun],
        VerificationRun | None,
    ]
    | None = None,
) -> AuthoritativeTransactionContext:
    """Load authoritative business-scoped transaction, document, extraction, and verification data."""
    if preloaded is not None:
        txn, docs, latest_runs_by_doc, latest_verification = preloaded
    else:
        txn = _get_business_transaction(db, ctx.business.id, transaction_id)
        docs, latest_runs_by_doc = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)

        latest_verification = db.scalar(
            select(VerificationRun)
            .options(
                selectinload(VerificationRun.findings),
                selectinload(VerificationRun.line_comparisons),
            )
            .where(
                VerificationRun.business_id == ctx.business.id,
                VerificationRun.transaction_id == txn.id,
            )
            .order_by(desc(VerificationRun.created_at))
        )
    verification_is_stale = (
        _compute_is_stale(latest_verification, docs, latest_runs_by_doc)
        if latest_verification is not None
        else False
    )

    settings = get_settings()
    conf_threshold = settings.extraction_low_confidence_threshold

    doc_snapshots: list[AgentDocumentSnapshot] = []
    valid_doc_map: dict[str, dict[str, Any]] = {}
    uncertain_fields: list[AgentUncertainFieldItem] = []
    human_corrected_fields: list[AgentHumanCorrectedFieldItem] = []
    missing_evidence_items: list[AgentMissingEvidenceItem] = []
    recommended_actions: list[AgentActionRecommendation] = []
    llm_documents: list[dict[str, Any]] = []

    processing_count = 0
    failed_count = 0
    docs_by_category: dict[str, list[Document]] = {
        "purchase_order": [],
        "tax_invoice": [],
        "delivery_challan": [],
        "goods_receipt_note": [],
        "other": [],
    }

    for doc in docs:
        docs_by_category.setdefault(doc.category, []).append(doc)
        ext_run = latest_runs_by_doc.get(doc.id)
        ext_status = ext_run.processing_status if ext_run is not None else None
        if doc.document_status == "processing" or ext_status == "processing":
            processing_count += 1
        if doc.document_status == "extraction_failed" or ext_status == "failed":
            failed_count += 1

        review_url = _doc_review_url(doc.id)
        doc_snapshots.append(
            AgentDocumentSnapshot(
                document_id=doc.id,
                title=doc.title,
                category=doc.category,
                version_number=doc.current_version_number,
                extraction_status=ext_status,
                extraction_review_status=ext_run.review_status if ext_run else None,
                overall_confidence=ext_run.overall_confidence if ext_run else None,
                review_url=review_url,
            )
        )

        page_count = ext_run.page_count if ext_run and ext_run.page_count else 1
        valid_doc_map[doc.id] = {
            "document_id": doc.id,
            "document_name": doc.title,
            "category": doc.category,
            "page_count": page_count,
            "review_url": review_url,
            "fields": {},
        }

        llm_fields: dict[str, dict[str, Any]] = {}
        llm_line_items: list[dict[str, Any]] = []

        if ext_run is None:
            missing_evidence_items.append(
                AgentMissingEvidenceItem(
                    issue_key=f"UNEXTRACTED_{doc.id}",
                    title=f"Extraction not yet run on '{doc.title}'",
                    missing_or_incomplete="Structured fields have not been extracted from this uploaded file.",
                    why_required="Structured extraction is required before deterministic verification and field-level review can run.",
                    likely_document=doc.title,
                    suggested_action=f"Open '{doc.title}' and run AI extraction.",
                    requires_human_review=True,
                    citations=[
                        AgentSourceCitation(
                            document_id=doc.id,
                            document_name=doc.title,
                            category=doc.category,
                            value_origin="suggested_action",
                            target_url=review_url,
                        )
                    ],
                )
            )
            recommended_actions.append(
                AgentActionRecommendation(
                    priority="high",
                    title=f"Extract '{doc.title}'",
                    reason="Uploaded file has not been extracted yet.",
                    target_label="Open Extraction Review",
                    target_url=review_url,
                )
            )
        elif ext_run.processing_status == "failed":
            missing_evidence_items.append(
                AgentMissingEvidenceItem(
                    issue_key=f"FAILED_EXTRACTION_{doc.id}",
                    title=f"Extraction failed for '{doc.title}'",
                    missing_or_incomplete=ext_run.error_message or "AI extraction run failed.",
                    why_required="Reliable extracted text and fields are needed to inspect this document.",
                    likely_document=doc.title,
                    suggested_action=f"Reprocess '{doc.title}' or replace it with a clearer PDF/image scan.",
                    requires_human_review=True,
                    citations=[
                        AgentSourceCitation(
                            document_id=doc.id,
                            document_name=doc.title,
                            category=doc.category,
                            value_origin="suggested_action",
                            target_url=review_url,
                        )
                    ],
                )
            )
            recommended_actions.append(
                AgentActionRecommendation(
                    priority="high",
                    title=f"Reprocess or replace '{doc.title}'",
                    reason="Latest extraction run failed.",
                    target_label="Inspect Document",
                    target_url=review_url,
                )
            )
        elif ext_run.processing_status == "completed":
            for field in ext_run.fields:
                effective = (
                    field.corrected_value
                    if field.corrected_value is not None
                    else field.extracted_value
                )
                is_human_corrected = field.review_status == "corrected" or (
                    field.corrected_value is not None
                    and field.corrected_value != field.extracted_value
                )
                is_uncertain = field.review_status == "rejected" or (
                    field.review_status == "pending"
                    and effective is not None
                    and (field.confidence is None or field.confidence < conf_threshold)
                )

                origin = (
                    "human_corrected"
                    if is_human_corrected
                    else "uncertain_extraction"
                    if is_uncertain
                    else "extracted"
                )
                valid_doc_map[doc.id]["fields"][field.field_key] = {
                    "field_label": field.field_label,
                    "effective_value": effective,
                    "source_page": field.source_page,
                    "value_origin": origin,
                }

                if effective is not None or field.review_status in {"corrected", "rejected"}:
                    llm_fields[field.field_key] = {
                        "label": field.field_label,
                        "value": effective,
                        "original_ai_value": field.extracted_value,
                        "human_corrected": is_human_corrected,
                        "confidence": field.confidence,
                        "review_status": field.review_status,
                        "uncertain": is_uncertain,
                        "source_page": field.source_page,
                    }

                if is_human_corrected:
                    human_corrected_fields.append(
                        AgentHumanCorrectedFieldItem(
                            document_id=doc.id,
                            document_name=doc.title,
                            field_label=field.field_label,
                            original_ai_value=field.extracted_value,
                            corrected_value=field.corrected_value,
                            source_page=field.source_page,
                            target_url=_doc_review_url(
                                doc.id,
                                page=field.source_page,
                                field_key=field.field_key,
                            ),
                        )
                    )

                if is_uncertain:
                    uncertain_fields.append(
                        AgentUncertainFieldItem(
                            document_id=doc.id,
                            document_name=doc.title,
                            category=doc.category,
                            field_key=field.field_key,
                            field_label=field.field_label,
                            extracted_value=effective,
                            confidence=field.confidence,
                            source_page=field.source_page,
                            review_status=field.review_status,
                            target_url=_doc_review_url(
                                doc.id,
                                page=field.source_page,
                                field_key=field.field_key,
                            ),
                        )
                    )

            line_items_cap = 25
            for item in ext_run.line_items[:line_items_cap]:
                raw_li: dict[str, Any] = {
                    "line_number": item.line_number,
                    "product_code": item.product_code,
                    "description": item.description,
                    "quantity": _dec_str(item.quantity),
                    "unit": item.unit,
                    "unit_price": _dec_str(item.unit_price),
                    "taxable_amount": _dec_str(item.taxable_amount),
                    "gst_amount": _dec_str(item.gst_amount),
                    "total_amount": _dec_str(item.total_amount),
                    "delivered_quantity": _dec_str(item.delivered_quantity),
                    "received_quantity": _dec_str(item.received_quantity),
                    "confidence": item.confidence,
                    "review_status": item.review_status,
                    "source_page": item.source_page,
                }
                llm_line_items.append({k: v for k, v in raw_li.items() if v is not None})

            for missing_key in list(ext_run.missing_fields_json or []):
                missing_evidence_items.append(
                    AgentMissingEvidenceItem(
                        issue_key=f"MISSING_FIELD_{doc.id}_{missing_key}",
                        title=f"Missing '{missing_key.replace('_', ' ')}' in '{doc.title}'",
                        missing_or_incomplete=f"Required field '{missing_key}' was not detected in '{doc.title}'.",
                        why_required="Complete document identifiers, dates, and totals are needed for cross-document verification.",
                        likely_document=doc.title,
                        suggested_action=f"Inspect '{doc.title}' and enter the value manually if present, or upload a clearer copy.",
                        requires_human_review=True,
                        citations=[
                            AgentSourceCitation(
                                document_id=doc.id,
                                document_name=doc.title,
                                category=doc.category,
                                field_key=missing_key,
                                value_origin="suggested_action",
                                target_url=_doc_review_url(doc.id, field_key=missing_key),
                            )
                        ],
                    )
                )

        total_items_count = len(ext_run.line_items) if ext_run else 0
        doc_prompt_entry: dict[str, Any] = {
            "document_id": doc.id,
            "title": doc.title,
            "category": doc.category,
            "version_number": doc.current_version_number,
            "extraction_status": ext_status,
            "extraction_review_status": ext_run.review_status if ext_run else None,
            "overall_confidence": ext_run.overall_confidence if ext_run else None,
            "missing_fields": list(ext_run.missing_fields_json or []) if ext_run else [],
            "fields": llm_fields,
            "line_items": llm_line_items,
        }
        if total_items_count > 25:
            doc_prompt_entry["line_items_truncated_count"] = total_items_count - 25
        llm_documents.append(doc_prompt_entry)

    # Check missing core document categories
    for cat, label, why in _CORE_CATEGORY_META:
        if not docs_by_category[cat]:
            missing_evidence_items.append(
                AgentMissingEvidenceItem(
                    issue_key=f"MISSING_DOC_{cat.upper()}",
                    title=f"Missing {label}",
                    missing_or_incomplete=f"No {label} has been uploaded for {txn.transaction_code}.",
                    why_required=why,
                    likely_document=label,
                    suggested_action=f"Upload the {label} (PDF, JPG, or PNG) in the Transaction Evidence Vault.",
                    requires_human_review=True,
                    citations=[],
                )
            )
            recommended_actions.append(
                AgentActionRecommendation(
                    priority="high" if cat in {"purchase_order", "tax_invoice"} else "medium",
                    title=f"Upload missing {label}",
                    reason=why,
                    target_label="Open Transaction Workspace",
                    target_url=_txn_url(txn.id),
                )
            )

    if uncertain_fields:
        first_unc = uncertain_fields[0]
        recommended_actions.append(
            AgentActionRecommendation(
                priority="high",
                title=f"Review {len(uncertain_fields)} uncertain extracted field(s)",
                reason=f"Fields such as '{first_unc.field_label}' in '{first_unc.document_name}' have low confidence pending human confirmation.",
                target_label="Review Uncertain Fields",
                target_url=first_unc.target_url,
            )
        )

    # Verification interpretations
    finding_interpretations: list[AgentFindingInterpretation] = []
    verified_findings: list[AgentFindingInterpretation] = []
    valid_rule_codes: set[str] = set()
    open_findings_count = 0
    llm_findings: list[dict[str, Any]] = []
    llm_line_comparisons: list[dict[str, Any]] = []

    if latest_verification is None:
        if docs:
            recommended_actions.append(
                AgentActionRecommendation(
                    priority="high",
                    title="Run Cross-Document Verification",
                    reason="Documents are attached, but deterministic cross-document checks have not been executed yet.",
                    target_label="Run Verification",
                    target_url=_txn_url(txn.id),
                )
            )
    else:
        if verification_is_stale:
            recommended_actions.insert(
                0,
                AgentActionRecommendation(
                    priority="high",
                    title="Re-run Verification (Evidence Updated)",
                    reason="Documents, extractions, or human corrections changed since the last verification run.",
                    target_label="Re-run Verification",
                    target_url=_txn_url(txn.id),
                ),
            )

        for finding in latest_verification.findings:
            valid_rule_codes.add(finding.rule_code)
            if finding.status != "pass":
                open_findings_count += 1

            citations: list[AgentSourceCitation] = []
            doc_names: list[str] = []
            for raw_ref in list(finding.affected_documents_json or []):
                if not isinstance(raw_ref, dict):
                    continue
                ref_doc_id = raw_ref.get("document_id")
                ref_title = str(raw_ref.get("title") or "Document")
                ref_page = raw_ref.get("source_page")
                ref_field_key = raw_ref.get("field_key")
                doc_names.append(ref_title)
                citations.append(
                    AgentSourceCitation(
                        document_id=ref_doc_id,
                        document_name=ref_title,
                        category=str(raw_ref.get("category") or "other"),
                        page_number=ref_page,
                        field_key=ref_field_key,
                        field_label=raw_ref.get("field_label"),
                        value_origin="confirmed_finding",
                        finding_rule_code=finding.rule_code,
                        target_url=(
                            _doc_review_url(
                                ref_doc_id,
                                page=ref_page if isinstance(ref_page, int) else None,
                                field_key=str(ref_field_key)
                                if ref_field_key and not str(ref_field_key).startswith("line_")
                                else None,
                            )
                            if ref_doc_id
                            else _txn_url(txn.id)
                        ),
                    )
                )

            if finding.status == "pass":
                where_text = (
                    ", ".join(doc_names)
                    if doc_names
                    else f"Transaction {txn.transaction_code} workspace"
                )
                verified_findings.append(
                    AgentFindingInterpretation(
                        rule_code=finding.rule_code,
                        finding_type=finding.finding_type,
                        severity=finding.severity,
                        status=finding.status,
                        title=finding.title,
                        what_was_detected=finding.explanation,
                        expected_value=finding.expected_value,
                        actual_value=finding.actual_value,
                        why_it_matters="Supports deterministic 3-way reconciliation across uploaded trade documents.",
                        where_to_verify=where_text,
                        recommended_next_step=finding.recommended_action or "No corrective action needed.",
                        citations=citations,
                    )
                )
            else:
                where_text = (
                    ", ".join(doc_names)
                    if doc_names
                    else f"Transaction {txn.transaction_code} workspace"
                )
                why_text = _FINDING_WHY_IT_MATTERS.get(
                    finding.finding_type,
                    "Unresolved discrepancies between trade documents can delay buyer payment reconciliation.",
                )
                finding_interpretations.append(
                    AgentFindingInterpretation(
                        rule_code=finding.rule_code,
                        finding_type=finding.finding_type,
                        severity=finding.severity,
                        status=finding.status,
                        title=finding.title,
                        what_was_detected=finding.explanation,
                        expected_value=finding.expected_value,
                        actual_value=finding.actual_value,
                        why_it_matters=why_text,
                        where_to_verify=where_text,
                        recommended_next_step=finding.recommended_action,
                        citations=citations,
                    )
                )
                if finding.status in {"fail", "warning"}:
                    target_doc = next((c.document_id for c in citations if c.document_id), None)
                    recommended_actions.append(
                        AgentActionRecommendation(
                            priority="high" if finding.status == "fail" else "medium",
                            title=finding.title,
                            reason=finding.recommended_action,
                            target_label="Review Cited Document" if target_doc else "Open Transaction",
                            target_url=_doc_review_url(target_doc) if target_doc else _txn_url(txn.id),
                        )
                    )

            llm_findings.append(
                {
                    "rule_code": finding.rule_code,
                    "finding_type": finding.finding_type,
                    "severity": finding.severity,
                    "status": finding.status,
                    "title": finding.title,
                    "expected_value": finding.expected_value,
                    "actual_value": finding.actual_value,
                    "variance_amount": _dec_str(finding.variance_amount),
                    "explanation": finding.explanation,
                    "recommended_action": finding.recommended_action,
                    "affected_documents": finding.affected_documents_json or [],
                }
            )

        for lc in latest_verification.line_comparisons[:30]:
            raw_lc = {
                "product_code": lc.product_code,
                "description": lc.description,
                "po_qty": _dec_str(lc.po_qty),
                "po_unit_price": _dec_str(lc.po_unit_price),
                "invoiced_qty": _dec_str(lc.invoiced_qty),
                "invoiced_unit_price": _dec_str(lc.invoiced_unit_price),
                "cumulative_delivered_qty": _dec_str(lc.cumulative_delivered_qty),
                "grn_received_qty": _dec_str(lc.grn_received_qty),
                "match_status": lc.match_status,
                "notes": lc.notes,
            }
            llm_line_comparisons.append({k: v for k, v in raw_lc.items() if v is not None})

    latest_readiness = db.scalar(
        select(ReadinessAssessment)
        .where(
            ReadinessAssessment.business_id == ctx.business.id,
            ReadinessAssessment.transaction_id == txn.id,
        )
        .order_by(desc(ReadinessAssessment.created_at))
        .limit(1)
    )
    recent_activities = db.scalars(
        select(TransactionActivity)
        .where(TransactionActivity.transaction_id == txn.id)
        .order_by(desc(TransactionActivity.created_at))
        .limit(5)
    ).all()

    evidence_brief = _build_executive_brief(
        txn=txn,
        docs=docs,
        latest_runs_by_doc=latest_runs_by_doc,
        latest_verification=latest_verification,
        verification_is_stale=verification_is_stale,
        missing_evidence_items=missing_evidence_items,
        finding_interpretations=finding_interpretations,
        uncertain_fields=uncertain_fields,
        human_corrected_fields=human_corrected_fields,
    )

    def _cat_field_val(cat: str, field_key: str) -> tuple[str | None, bool]:
        cat_docs = docs_by_category.get(cat, [])
        if not cat_docs:
            return None, False
        vals: list[str] = []
        any_uncertain = False
        for d in cat_docs:
            fmeta = (valid_doc_map.get(d.id) or {}).get("fields", {}).get(field_key)
            if fmeta and fmeta.get("effective_value"):
                vals.append(str(fmeta["effective_value"]))
                if fmeta.get("value_origin") == "uncertain_extraction":
                    any_uncertain = True
        return (", ".join(vals) if vals else None), any_uncertain

    def _cat_presence(cat: str) -> str:
        cat_docs = docs_by_category.get(cat, [])
        return f"Uploaded ({len(cat_docs)})" if cat_docs else "Missing"

    qty_recon = evidence_brief.quantity_reconciliation.model_dump()
    po_num, po_num_unc = _cat_field_val("purchase_order", "document_number")
    inv_num, inv_num_unc = _cat_field_val("tax_invoice", "document_number")
    dc_num, dc_num_unc = _cat_field_val("delivery_challan", "document_number")
    grn_num, grn_num_unc = _cat_field_val("goods_receipt_note", "document_number")

    po_total, po_tot_unc = _cat_field_val("purchase_order", "grand_total")
    inv_total, inv_tot_unc = _cat_field_val("tax_invoice", "grand_total")

    has_missing_core = any(not docs_by_category[cat] for cat, _, _ in _CORE_CATEGORY_META)
    amount_mismatch = any(
        f.finding_type in {"amount_match", "line_pricing", "arithmetic_check", "arithmetic_error"}
        and f.status == "fail"
        for f in finding_interpretations
    )
    qty_mismatch = any(
        f.finding_type in {"partial_delivery", "delivery_match", "grn_receipt"}
        and f.status == "fail"
        for f in finding_interpretations
    )
    qty_warning = any(
        f.finding_type in {"partial_delivery", "delivery_match", "grn_receipt"}
        and f.status == "warning"
        for f in finding_interpretations
    )

    # Category-level breakdown (PO, Tax Invoice, Delivery Challan, GRN)
    category_statuses: list[AgentCategoryEvidenceStatus] = []
    qty_key_by_cat = {
        "purchase_order": "ordered_total",
        "tax_invoice": "invoiced_total",
        "delivery_challan": "delivered_total",
        "goods_receipt_note": "received_total",
    }
    for cat, label, _why in _CORE_CATEGORY_META:
        cat_docs = docs_by_category.get(cat, [])
        if not cat_docs:
            category_statuses.append(
                AgentCategoryEvidenceStatus(
                    category=cat,  # type: ignore[arg-type]
                    label=label,
                    upload_status="missing",
                    document_count=0,
                    extraction_status=None,
                    verification_status="missing",
                    outstanding_issues=[f"Upload {label} to complete evidence chain."],
                    upload_url=_txn_url(txn.id),
                )
            )
            continue

        primary_doc = cat_docs[0]
        primary_run = latest_runs_by_doc.get(primary_doc.id)
        ext_statuses = [
            (latest_runs_by_doc[d.id].processing_status if d.id in latest_runs_by_doc else "not_started")
            for d in cat_docs
        ]
        if any(s == "failed" for s in ext_statuses):
            agg_ext = "failed"
        elif any(s == "processing" for s in ext_statuses):
            agg_ext = "processing"
        elif any(s == "not_started" for s in ext_statuses):
            agg_ext = "pending"
        else:
            agg_ext = "completed"

        doc_num, _ = _cat_field_val(cat, "document_number")
        doc_date, _ = _cat_field_val(cat, "document_date")
        doc_total, _ = _cat_field_val(cat, "grand_total")
        doc_qty = qty_recon.get(qty_key_by_cat[cat])

        cat_doc_ids = {d.id for d in cat_docs}
        cat_open_findings = [
            f
            for f in finding_interpretations
            if any(c.document_id in cat_doc_ids for c in f.citations)
        ]
        cat_uncertain = [u for u in uncertain_fields if u.document_id in cat_doc_ids]

        if latest_verification is None:
            cat_ver_status = "not_verified"
        elif any(f.status == "fail" for f in cat_open_findings):
            cat_ver_status = "mismatch"
        elif cat_open_findings or cat_uncertain:
            cat_ver_status = "attention"
        else:
            cat_ver_status = "verified"

        issues: list[str] = [f.title for f in cat_open_findings[:3]]
        if cat_uncertain:
            issues.append(f"{len(cat_uncertain)} uncertain field(s) need review")
        if agg_ext in {"failed", "pending"}:
            issues.append(f"Extraction {agg_ext}")

        category_statuses.append(
            AgentCategoryEvidenceStatus(
                category=cat,  # type: ignore[arg-type]
                label=label,
                upload_status="uploaded",
                document_count=len(cat_docs),
                extraction_status=agg_ext,
                verification_status=cat_ver_status,  # type: ignore[arg-type]
                document_number=doc_num,
                document_date=doc_date,
                total_amount=doc_total,
                total_quantity=doc_qty,
                outstanding_issues=issues,
                primary_document_id=primary_doc.id,
                review_url=_doc_review_url(primary_doc.id),
                upload_url=_txn_url(txn.id),
            )
        )

    # Dynamic, transaction-aware suggested questions based on actual DB state
    suggestions_list: list[AgentSuggestionItem] = []
    if not docs:
        suggestions_list.extend(
            [
                AgentSuggestionItem(
                    id="upload_first",
                    label="Which document should I upload first?",
                    question="Which document should I upload first for this transaction and why?",
                    category="missing",
                ),
                AgentSuggestionItem(
                    id="claim_status",
                    label="Explain the payment verification status",
                    question="Analyze this transaction and explain the current payment verification status and why it is not ready yet.",
                    category="overview",
                ),
                AgentSuggestionItem(
                    id="missing_evidence",
                    label="Which documents are missing?",
                    question="Which documents are missing for this transaction and what should I upload first?",
                    category="missing",
                ),
                AgentSuggestionItem(
                    id="required_actions",
                    label="What actions are required before payment follow-up?",
                    question="What actions are required before payment verification can be completed for this transaction?",
                    category="correction",
                ),
                AgentSuggestionItem(
                    id="improvement_checklist",
                    label="Summarize the evidence available",
                    question="Summarize the evidence currently available for this transaction and list the steps to complete it.",
                    category="overview",
                ),
            ]
        )
    else:
        if latest_verification is None:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="ready_to_verify",
                    label="Are my uploaded documents ready for verification?",
                    question="Summarize my uploaded documents and tell me if this transaction is ready for verification or missing anything.",
                    category="overview",
                )
            )
        elif verification_is_stale:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="stale_explain",
                    label="Why is verification marked stale?",
                    question="What changed since the last verification run and what should I re-check now?",
                    category="verification",
                )
            )

        if amount_mismatch:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="amount_mismatch",
                    label="Why do my invoice and PO amounts differ?",
                    question="Are there any discrepancies between the invoice and purchase order amounts or pricing? Is the claimed amount supported?",
                    category="verification",
                )
            )

        if qty_mismatch or qty_warning:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="qty_reconciliation",
                    label="Is the invoiced quantity backed by delivery & GRN?",
                    question="Compare ordered, invoiced, dispatched challan, and GRN received quantities and explain any gap.",
                    category="delivery",
                )
            )

        if uncertain_fields:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="uncertain_review",
                    label="Which fields need manual review?",
                    question="Which extracted fields have low confidence or require human review before relying on verification?",
                    category="correction",
                )
            )

        if has_missing_core:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="missing_evidence",
                    label="What documents are missing?",
                    question="Which documents, extracted fields, or buyer confirmations are missing, and which should I upload first?",
                    category="missing",
                )
            )

        if finding_interpretations:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="explain_discrepancies",
                    label="Explain all verification findings",
                    question="Explain all verification findings in simple business language with expected vs actual values and document references.",
                    category="verification",
                )
            )
            suggestions_list.append(
                AgentSuggestionItem(
                    id="what_first",
                    label="What should I fix first?",
                    question="What should I do next, and which fix or document upload should I prioritize first?",
                    category="correction",
                )
            )

        # Always offer comparison and executive summary if slots remain
        if len(suggestions_list) < 6 and not amount_mismatch and not (qty_mismatch or qty_warning):
            suggestions_list.append(
                AgentSuggestionItem(
                    id="delivery_summary",
                    label="Compare my purchase order and invoice",
                    question="Compare my purchase order, tax invoice, delivery challans, and GRN across amounts, quantities, GSTINs, and dates.",
                    category="delivery",
                )
            )
        if len(suggestions_list) < 6:
            suggestions_list.append(
                AgentSuggestionItem(
                    id="explain_txn",
                    label="Summarize the entire transaction",
                    question="Summarize the entire transaction, current evidence status, readiness, and recommended next actions.",
                    category="overview",
                )
            )
        if len(suggestions_list) < 6 and (has_missing_core or finding_interpretations or uncertain_fields):
            suggestions_list.append(
                AgentSuggestionItem(
                    id="improvement_checklist",
                    label="Generate an evidence improvement checklist",
                    question="Generate a prioritized evidence improvement checklist for this transaction.",
                    category="correction",
                )
            )

    suggestions_list = suggestions_list[:6]

    summary = AgentSummaryResponse(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        transaction_title=txn.title,
        transaction_status=txn.status,
        buyer_name=txn.buyer_name,
        supplier_name=ctx.business.business_name,
        claimed_amount=_dec_str(txn.claimed_amount) or "0.00",
        currency=txn.currency,
        documents_total=len(docs),
        documents_processing_count=processing_count,
        documents_failed_count=failed_count,
        documents=doc_snapshots,
        category_statuses=category_statuses,
        has_verification_run=latest_verification is not None,
        verification_run_id=latest_verification.id if latest_verification else None,
        verification_status=latest_verification.overall_status if latest_verification else None,
        verification_is_stale=verification_is_stale,
        open_findings_count=open_findings_count,
        readiness_status=latest_readiness.readiness_status if latest_readiness else None,
        readiness_headline=latest_readiness.headline if latest_readiness else None,
        missing_evidence_items=missing_evidence_items,
        finding_interpretations=finding_interpretations,
        verified_findings=verified_findings,
        uncertain_fields=uncertain_fields,
        human_corrected_fields=human_corrected_fields,
        recommended_actions=recommended_actions[:8],
        evidence_brief=evidence_brief,
        suggestions=suggestions_list,
    )

    comparison_rows: list[AgentComparisonRow] = [
        AgentComparisonRow(
            dimension="Document Status",
            po_value=_cat_presence("purchase_order"),
            invoice_value=_cat_presence("tax_invoice"),
            challan_value=_cat_presence("delivery_challan"),
            grn_value=_cat_presence("goods_receipt_note"),
            status="missing" if has_missing_core else "match",
        ),
        AgentComparisonRow(
            dimension="Document Ref #",
            po_value=po_num or ("Missing" if not docs_by_category["purchase_order"] else "Not extracted"),
            invoice_value=inv_num or ("Missing" if not docs_by_category["tax_invoice"] else "Not extracted"),
            challan_value=dc_num or ("Missing" if not docs_by_category["delivery_challan"] else "Not extracted"),
            grn_value=grn_num or ("Missing" if not docs_by_category["goods_receipt_note"] else "Not extracted"),
            status=(
                "uncertain"
                if (po_num_unc or inv_num_unc or dc_num_unc or grn_num_unc)
                else ("missing" if has_missing_core else "match")
            ),
        ),
        AgentComparisonRow(
            dimension="Total Quantity",
            po_value=qty_recon.get("ordered_total") or "Missing",
            invoice_value=qty_recon.get("invoiced_total") or "Missing",
            challan_value=qty_recon.get("delivered_total") or "Missing",
            grn_value=qty_recon.get("received_total") or "Missing",
            status=(
                "mismatch"
                if qty_mismatch
                else (
                    "warning"
                    if qty_warning
                    else (
                        "missing"
                        if any(
                            qty_recon.get(k) is None
                            for k in ("ordered_total", "invoiced_total", "delivered_total", "received_total")
                        )
                        else "match"
                    )
                )
            ),
        ),
        AgentComparisonRow(
            dimension=f"Document Total ({txn.currency})",
            po_value=po_total or ("Missing" if not docs_by_category["purchase_order"] else "Not extracted"),
            invoice_value=inv_total or ("Missing" if not docs_by_category["tax_invoice"] else "Not extracted"),
            challan_value="—",
            grn_value="—",
            status=(
                "uncertain"
                if (po_tot_unc or inv_tot_unc)
                else ("mismatch" if amount_mismatch else ("missing" if not po_total or not inv_total else "match"))
            ),
        ),
    ]

    llm_context: dict[str, Any] = {
        "transaction": {
            "transaction_id": txn.id,
            "transaction_code": txn.transaction_code,
            "title": txn.title,
            "status": txn.status,
            "po_number": txn.po_number,
            "po_date": txn.po_date.isoformat() if txn.po_date else None,
            "invoice_number": txn.invoice_number,
            "invoice_date": txn.invoice_date.isoformat(),
            "buyer_name": txn.buyer_name,
            "buyer_gstin": txn.buyer_gstin,
            "supplier_name": ctx.business.business_name,
            "supplier_gstin": ctx.business.gstin,
            "claimed_amount": _dec_str(txn.claimed_amount),
            "currency": txn.currency,
            "payment_due_date": txn.payment_due_date.isoformat() if txn.payment_due_date else None,
            "payment_terms": txn.payment_terms,
        },
        "readiness": {
            "latest_assessed_status": latest_readiness.readiness_status if latest_readiness else None,
            "latest_headline": latest_readiness.headline if latest_readiness else None,
            "verification_is_stale": verification_is_stale,
            "quantity_reconciliation": qty_recon,
        },
        "documents": llm_documents,
        "verification": {
            "has_verification_run": latest_verification is not None,
            "verification_is_stale": verification_is_stale,
            "overall_status": latest_verification.overall_status if latest_verification else None,
            "findings": llm_findings,
            "line_comparisons": llm_line_comparisons,
        },
        "missing_core_categories": [
            cat for cat, _label, _why in _CORE_CATEGORY_META if not docs_by_category[cat]
        ],
        "missing_evidence_details": [
            {
                "issue_key": m.issue_key,
                "title": m.title,
                "missing_or_incomplete": m.missing_or_incomplete,
                "why_required": m.why_required,
                "suggested_action": m.suggested_action,
            }
            for m in missing_evidence_items[:12]
        ],
        "uncertain_fields_summary": [
            {
                "document_id": u.document_id,
                "document_name": u.document_name,
                "field_key": u.field_key,
                "field_label": u.field_label,
                "extracted_value": u.extracted_value,
                "confidence": u.confidence,
                "source_page": u.source_page,
            }
            for u in uncertain_fields[:12]
        ],
        "human_corrected_fields_summary": [
            {
                "document_id": c.document_id,
                "document_name": c.document_name,
                "field_label": c.field_label,
                "original_ai_value": c.original_ai_value,
                "corrected_value": c.corrected_value,
                "source_page": c.source_page,
            }
            for c in human_corrected_fields[:12]
        ],
        "recent_history": [
            {
                "action": act.action,
                "summary": act.summary,
                "actor": act.actor_name_snapshot,
                "created_at": act.created_at.isoformat(),
            }
            for act in recent_activities
        ],
        "comparison_snapshot": [row.model_dump() for row in comparison_rows],
    }

    findings_by_rule = {f.rule_code: f for f in finding_interpretations}

    return AuthoritativeTransactionContext(
        txn=txn,
        docs=docs,
        latest_runs_by_doc=latest_runs_by_doc,
        latest_verification=latest_verification,
        verification_is_stale=verification_is_stale,
        summary=summary,
        suggestions=AgentSuggestionsResponse(transaction_id=txn.id, suggestions=suggestions_list),
        valid_doc_map=valid_doc_map,
        valid_rule_codes=valid_rule_codes,
        findings_by_rule=findings_by_rule,
        comparison_rows=comparison_rows,
        llm_context=llm_context,
    )
