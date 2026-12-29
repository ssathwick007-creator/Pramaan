from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document
from app.models.extraction import DocumentExtractionRun
from app.models.readiness import ReadinessAssessment
from app.models.transaction import Transaction, TransactionActivity
from app.models.verification import VerificationRun
from app.schemas.agent import (
    AgentActionRecommendation,
    AgentSourceCitation,
    AgentUncertainFieldItem,
)
from app.schemas.readiness import (
    DocumentCompletenessItem,
    ReadinessAssessmentSummary,
    ReadinessFinancialSummary,
    ReadinessOverviewItem,
    ReadinessOverviewResponse,
    ReadinessVerificationFreshness,
    TransactionReadinessResponse,
)
from app.services.agent_context_service import (
    _doc_review_url,
    _txn_url,
    build_transaction_agent_context,
)
from app.services.auth_service import SessionContext
from app.services.readiness_rules import (
    NON_APPROVAL_DISCLAIMER,
    ReadinessEvaluationInput,
    evaluate_transaction_readiness,
)
from app.services.transaction_service import _require_write_role

_CATEGORY_META: list[tuple[str, str, bool]] = [
    ("purchase_order", "Purchase Order", True),
    ("tax_invoice", "Tax Invoice", True),
    ("delivery_challan", "Delivery Challan", True),
    ("goods_receipt_note", "Goods Receipt Note", True),
    ("other", "Supporting Documents", False),
]


def _dec_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _parse_money(value: str | None) -> Decimal | None:
    if not value:
        return None
    cleaned = value.replace(",", "").replace("₹", "").replace("$", "").strip()
    if not cleaned:
        return None
    try:
        dec = Decimal(cleaned)
        return dec if dec.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def _extract_doc_grand_total(
    docs: list[Document],
    latest_runs_by_doc: dict[str, DocumentExtractionRun],
    category: str,
) -> Decimal | None:
    for doc in docs:
        if doc.category != category:
            continue
        run = latest_runs_by_doc.get(doc.id)
        if run is None or run.processing_status != "completed":
            continue
        for field in run.fields:
            if field.field_key == "grand_total":
                effective = (
                    field.corrected_value
                    if field.corrected_value is not None
                    else field.extracted_value
                )
                parsed = _parse_money(effective)
                if parsed is not None:
                    return parsed
    return None


def _to_assessment_summary(record: ReadinessAssessment) -> ReadinessAssessmentSummary:
    return ReadinessAssessmentSummary(
        id=record.id,
        transaction_id=record.transaction_id,
        readiness_status=record.readiness_status,  # type: ignore[arg-type]
        headline=record.headline,
        explanation=record.explanation,
        verification_run_id=record.verification_run_id,
        verification_overall_status=record.verification_overall_status,
        verification_is_stale=record.verification_is_stale,
        documents_present_count=record.documents_present_count,
        missing_evidence_count=record.missing_evidence_count,
        discrepancy_count=record.discrepancy_count,
        uncertain_count=record.uncertain_count,
        action_count=record.action_count,
        assessed_by_name=record.assessed_by_name_snapshot,
        created_at=record.created_at,
    )


def _compute_live_readiness(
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
    skip_history_query: bool = False,
) -> tuple[Transaction, TransactionReadinessResponse]:
    auth_ctx = build_transaction_agent_context(db, ctx, transaction_id, preloaded=preloaded)
    txn = auth_ctx.txn
    docs = auth_ctx.docs
    latest_runs_by_doc = auth_ctx.latest_runs_by_doc
    latest_verification = auth_ctx.latest_verification
    summary = auth_ctx.summary

    settings = get_settings()
    conf_threshold = settings.extraction_low_confidence_threshold

    # Gather line-item level uncertainty alongside header field uncertainty
    uncertain_items: list[AgentUncertainFieldItem] = list(summary.uncertain_fields)
    failed_extraction_docs_count = 0
    pending_extraction_docs_count = 0

    docs_by_cat: dict[str, list[Document]] = {
        "purchase_order": [],
        "tax_invoice": [],
        "delivery_challan": [],
        "goods_receipt_note": [],
        "other": [],
    }
    for doc in docs:
        docs_by_cat.setdefault(doc.category, []).append(doc)
        run = latest_runs_by_doc.get(doc.id)
        if run is None or run.processing_status in {"pending", "processing"}:
            pending_extraction_docs_count += 1
        elif run.processing_status == "failed":
            failed_extraction_docs_count += 1
        elif run.processing_status == "completed":
            for li in run.line_items:
                is_li_uncertain = li.review_status == "rejected" or (
                    li.review_status == "pending"
                    and (li.confidence is None or li.confidence < conf_threshold)
                )
                if is_li_uncertain:
                    uncertain_items.append(
                        AgentUncertainFieldItem(
                            document_id=doc.id,
                            document_name=doc.title,
                            category=doc.category,
                            field_key=f"line_item_{li.line_number}",
                            field_label=f"Line {li.line_number}: {li.description or li.product_code or 'Item'}",
                            extracted_value=_dec_str(li.quantity),
                            confidence=li.confidence,
                            source_page=li.source_page,
                            review_status=li.review_status,
                            target_url=_doc_review_url(doc.id, page=li.source_page),
                        )
                    )

    document_completeness: list[DocumentCompletenessItem] = []
    for cat, label, required_for_readiness in _CATEGORY_META:
        cat_docs = docs_by_cat.get(cat, [])
        completed_cnt = 0
        failed_cnt = 0
        pending_cnt = 0
        for d in cat_docs:
            r = latest_runs_by_doc.get(d.id)
            if r is not None and r.processing_status == "completed":
                completed_cnt += 1
            elif r is not None and r.processing_status == "failed":
                failed_cnt += 1
            else:
                pending_cnt += 1

        if not cat_docs:
            cat_status = "missing" if required_for_readiness else "optional_empty"
        elif completed_cnt > 0 and failed_cnt == 0 and pending_cnt == 0:
            cat_status = "complete"
        elif failed_cnt > 0:
            cat_status = "failed"
        else:
            cat_status = "incomplete"

        document_completeness.append(
            DocumentCompletenessItem(
                category=cat,  # type: ignore[arg-type]
                label=label,
                required_for_readiness=required_for_readiness,
                uploaded_count=len(cat_docs),
                completed_extraction_count=completed_cnt,
                failed_extraction_count=failed_cnt,
                pending_extraction_count=pending_cnt,
                status=cat_status,  # type: ignore[arg-type]
                document_ids=[d.id for d in cat_docs],
                document_titles=[d.title for d in cat_docs],
                primary_review_url=_doc_review_url(cat_docs[0].id) if cat_docs else None,
            )
        )

    confirmed_discrepancies = [
        f for f in summary.finding_interpretations if f.status in {"fail", "warning"}
    ]
    missing_findings_count = latest_verification.missing_count if latest_verification else 0
    uncertain_findings_count = latest_verification.uncertain_count if latest_verification else 0

    if latest_verification is None:
        freshness = ReadinessVerificationFreshness(
            has_verification_run=False,
            verification_run_id=None,
            verification_overall_status=None,
            verification_completed_at=None,
            is_stale=False,
            freshness_label="Not Verified Yet",
            freshness_reason="No cross-document verification run has been recorded for this transaction.",
        )
    elif auth_ctx.verification_is_stale:
        freshness = ReadinessVerificationFreshness(
            has_verification_run=True,
            verification_run_id=latest_verification.id,
            verification_overall_status=latest_verification.overall_status,
            verification_completed_at=latest_verification.completed_at,
            is_stale=True,
            freshness_label="Stale Verification",
            freshness_reason=(
                "Documents, versions, or human corrections changed after the latest verification run "
                "and require re-verification."
            ),
        )
    else:
        freshness = ReadinessVerificationFreshness(
            has_verification_run=True,
            verification_run_id=latest_verification.id,
            verification_overall_status=latest_verification.overall_status,
            verification_completed_at=latest_verification.completed_at,
            is_stale=False,
            freshness_label="Current",
            freshness_reason="Verification snapshot matches all active document versions and human corrections.",
        )

    po_total = _extract_doc_grand_total(docs, latest_runs_by_doc, "purchase_order")
    inv_total = _extract_doc_grand_total(docs, latest_runs_by_doc, "tax_invoice")
    po_inv_rule_failed = any(
        f.rule_code in {"PO_INV_REFERENCE_MATCH", "INV_VS_PO_AMOUNT", "PO_VS_INV_LINE_PRICING"}
        for f in confirmed_discrepancies
    )
    po_inv_consistent: bool | None = None
    if latest_verification is not None:
        po_ready = any(
            c.category == "purchase_order" and c.completed_extraction_count > 0
            for c in document_completeness
        )
        inv_ready = any(
            c.category == "tax_invoice" and c.completed_extraction_count > 0
            for c in document_completeness
        )
        if po_inv_rule_failed:
            po_inv_consistent = False
        elif po_ready and inv_ready:
            po_inv_consistent = True

    qr = summary.evidence_brief.quantity_reconciliation
    ordered_vs_billed_consistent: bool | None = None
    if qr.ordered_total is not None and qr.invoiced_total is not None:
        try:
            ordered_vs_billed_consistent = Decimal(qr.ordered_total) == Decimal(qr.invoiced_total)
        except (InvalidOperation, ValueError):
            ordered_vs_billed_consistent = None

    financial_summary = ReadinessFinancialSummary(
        currency=txn.currency,
        claimed_amount=summary.claimed_amount,
        po_documented_total=_dec_str(po_total),
        invoice_documented_total=_dec_str(inv_total),
        po_vs_invoice_consistent=po_inv_consistent,
        ordered_vs_billed_consistent=ordered_vs_billed_consistent,
    )

    eval_out = evaluate_transaction_readiness(
        ReadinessEvaluationInput(
            transaction_code=txn.transaction_code,
            documents_total=len(docs),
            document_completeness=document_completeness,
            freshness=freshness,
            quantity_reconciliation=qr,
            financial_summary=financial_summary,
            confirmed_discrepancies=confirmed_discrepancies,
            missing_evidence=summary.missing_evidence_items,
            uncertain_information=uncertain_items,
            missing_findings_count=missing_findings_count,
            uncertain_findings_count=uncertain_findings_count,
            human_corrected_count=len(summary.human_corrected_fields),
            failed_extraction_docs_count=failed_extraction_docs_count,
            pending_extraction_docs_count=pending_extraction_docs_count,
        )
    )

    # Deduplicate & prioritize source references across discrepancies, uncertain fields, and documents
    source_refs: list[AgentSourceCitation] = []
    seen_ref_keys: set[tuple[str | None, int | None, str | None, str]] = set()

    def _add_ref(ref: AgentSourceCitation) -> None:
        key = (ref.document_id, ref.page_number, ref.field_key, ref.value_origin)
        if key in seen_ref_keys:
            return
        seen_ref_keys.add(key)
        source_refs.append(ref)

    for disc in confirmed_discrepancies:
        for cit in disc.citations:
            _add_ref(cit)
    for unc in uncertain_items:
        _add_ref(
            AgentSourceCitation(
                document_id=unc.document_id,
                document_name=unc.document_name,
                category=unc.category,
                page_number=unc.source_page,
                field_key=unc.field_key,
                field_label=unc.field_label,
                extracted_value=unc.extracted_value,
                value_origin="uncertain_extraction",
                target_url=unc.target_url,
            )
        )
    for doc_snap in summary.documents:
        _add_ref(
            AgentSourceCitation(
                document_id=doc_snap.document_id,
                document_name=doc_snap.title,
                category=doc_snap.category,
                value_origin="extracted",
                target_url=doc_snap.review_url,
            )
        )

    # Ensure line-item uncertainty also surfaces as a required corrective action
    actions: list[AgentActionRecommendation] = list(summary.recommended_actions)
    if uncertain_items and not summary.uncertain_fields:
        first_li = uncertain_items[0]
        actions.insert(
            0,
            AgentActionRecommendation(
                priority="high",
                title=f"Review {len(uncertain_items)} uncertain line-item extraction(s)",
                reason=f"'{first_li.field_label}' in '{first_li.document_name}' has low confidence pending human review.",
                target_label="Review Line Items",
                target_url=first_li.target_url,
            ),
        )
    if not actions and eval_out.readiness_status == "READY_FOR_REVIEW":
        actions.append(
            AgentActionRecommendation(
                priority="low",
                title="Proceed to final human review / dossier inspection",
                reason="All core evidence is uploaded, extracted cleanly, and verified with zero discrepancies.",
                target_label="Open Transaction",
                target_url=_txn_url(txn.id),
            )
        )

    if skip_history_query:
        history: list[ReadinessAssessmentSummary] = []
    else:
        history_rows = db.scalars(
            select(ReadinessAssessment)
            .where(
                ReadinessAssessment.business_id == ctx.business.id,
                ReadinessAssessment.transaction_id == txn.id,
            )
            .order_by(desc(ReadinessAssessment.created_at))
            .limit(20)
        ).all()
        history = [_to_assessment_summary(row) for row in history_rows]

    assessed_at = datetime.now(timezone.utc)
    response = TransactionReadinessResponse(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        transaction_title=txn.title,
        transaction_status=txn.status,
        buyer_name=txn.buyer_name,
        supplier_name=ctx.business.business_name,
        readiness_status=eval_out.readiness_status,
        headline=eval_out.headline,
        explanation=eval_out.explanation,
        non_approval_disclaimer=NON_APPROVAL_DISCLAIMER,
        assessed_at=assessed_at,
        verification_freshness=freshness,
        supporting_evidence=eval_out.supporting_evidence,
        outstanding_issues=eval_out.outstanding_issues,
        rule_checks=eval_out.rule_checks,
        document_completeness=document_completeness,
        quantity_reconciliation=qr,
        financial_summary=financial_summary,
        confirmed_discrepancies=confirmed_discrepancies,
        missing_evidence=summary.missing_evidence_items,
        uncertain_information=uncertain_items,
        human_corrected_fields=summary.human_corrected_fields,
        required_corrective_actions=actions[:10],
        source_references=source_refs[:20],
        missing_evidence_count=len(summary.missing_evidence_items),
        discrepancy_count=len(confirmed_discrepancies),
        uncertain_count=len(uncertain_items),
        human_corrected_count=len(summary.human_corrected_fields),
        latest_recorded_assessment=history[0] if history else None,
        assessment_history=history,
    )
    return txn, response


def get_transaction_readiness(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionReadinessResponse:
    """Return live deterministic readiness analysis plus historical checkpoints."""
    _txn, response = _compute_live_readiness(db, ctx, transaction_id)
    return response


def record_transaction_readiness_assessment(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> TransactionReadinessResponse:
    """Execute live deterministic readiness classification and persist an immutable checkpoint."""
    _require_write_role(ctx)
    txn, response = _compute_live_readiness(db, ctx, transaction_id)

    checkpoint = ReadinessAssessment(
        business_id=ctx.business.id,
        transaction_id=txn.id,
        assessed_by_user_id=ctx.user.id,
        assessed_by_name_snapshot=ctx.user.full_name,
        verification_run_id=response.verification_freshness.verification_run_id,
        readiness_status=response.readiness_status,
        verification_is_stale=response.verification_freshness.is_stale,
        verification_overall_status=response.verification_freshness.verification_overall_status,
        documents_present_count=sum(c.uploaded_count for c in response.document_completeness),
        missing_evidence_count=response.missing_evidence_count,
        discrepancy_count=response.discrepancy_count,
        uncertain_count=response.uncertain_count,
        action_count=len(response.required_corrective_actions),
        headline=response.headline[:240],
        explanation=response.explanation,
        snapshot_json={
            "rule_checks": [r.model_dump() for r in response.rule_checks],
            "quantity_reconciliation": response.quantity_reconciliation.model_dump(),
            "financial_summary": response.financial_summary.model_dump(),
        },
        created_at=response.assessed_at,
    )
    db.add(checkpoint)
    db.flush()

    activity = TransactionActivity(
        transaction_id=txn.id,
        business_id=ctx.business.id,
        actor_user_id=ctx.user.id,
        actor_name_snapshot=ctx.user.full_name,
        action="readiness_assessed",
        summary=f"Recorded Evidence Readiness checkpoint: {response.readiness_status}.",
        changes_json={
            "readiness_assessment_id": checkpoint.id,
            "readiness_status": response.readiness_status,
            "verification_is_stale": response.verification_freshness.is_stale,
            "discrepancy_count": response.discrepancy_count,
            "missing_evidence_count": response.missing_evidence_count,
            "uncertain_count": response.uncertain_count,
        },
    )
    db.add(activity)
    db.commit()

    # Re-fetch updated history list
    _txn, refreshed = _compute_live_readiness(db, ctx, transaction_id)
    return refreshed


def get_readiness_overview(
    db: Session,
    ctx: SessionContext,
) -> ReadinessOverviewResponse:
    """Compute live deterministic readiness across all active workspace transactions in O(1) queries."""
    from app.services.verification_service import _load_business_evidence_bulk

    txns = db.scalars(
        select(Transaction)
        .where(
            Transaction.business_id == ctx.business.id,
            Transaction.status != "archived",
        )
        .order_by(desc(Transaction.updated_at))
    ).all()

    docs_by_txn, latest_ext_by_txn, latest_vrun_by_txn = _load_business_evidence_bulk(
        db, ctx.business.id, include_verification_details=True
    )

    latest_recorded_rows = db.scalars(
        select(ReadinessAssessment)
        .where(ReadinessAssessment.business_id == ctx.business.id)
        .order_by(desc(ReadinessAssessment.created_at))
    ).all()
    latest_recorded_by_txn: dict[str, datetime] = {}
    for row in latest_recorded_rows:
        if row.transaction_id not in latest_recorded_by_txn:
            latest_recorded_by_txn[row.transaction_id] = row.created_at

    items: list[ReadinessOverviewItem] = []
    ready_cnt = 0
    action_cnt = 0
    insufficient_cnt = 0
    stale_cnt = 0

    for txn in txns:
        _t, res = _compute_live_readiness(
            db,
            ctx,
            txn.id,
            preloaded=(
                txn,
                docs_by_txn.get(txn.id, []),
                latest_ext_by_txn.get(txn.id, {}),
                latest_vrun_by_txn.get(txn.id),
            ),
            skip_history_query=True,
        )
        if res.readiness_status == "READY_FOR_REVIEW":
            ready_cnt += 1
        elif res.readiness_status == "ACTION_REQUIRED":
            action_cnt += 1
        else:
            insufficient_cnt += 1
        if res.verification_freshness.is_stale:
            stale_cnt += 1

        docs_count = sum(c.uploaded_count for c in res.document_completeness)
        items.append(
            ReadinessOverviewItem(
                transaction_id=txn.id,
                transaction_code=txn.transaction_code,
                transaction_title=txn.title,
                buyer_name=txn.buyer_name,
                claimed_amount=_dec_str(txn.claimed_amount) or "0.00",
                currency=txn.currency,
                transaction_status=txn.status,
                readiness_status=res.readiness_status,
                headline=res.headline,
                verification_is_stale=res.verification_freshness.is_stale,
                has_verification_run=res.verification_freshness.has_verification_run,
                documents_count=docs_count,
                missing_evidence_count=res.missing_evidence_count,
                discrepancy_count=res.discrepancy_count,
                uncertain_count=res.uncertain_count,
                assessed_at=res.assessed_at,
                latest_recorded_at=latest_recorded_by_txn.get(txn.id),
            )
        )

    return ReadinessOverviewResponse(
        items=items,
        total_transactions=len(items),
        ready_for_review_count=ready_cnt,
        action_required_count=action_cnt,
        insufficient_information_count=insufficient_cnt,
        stale_count=stale_cnt,
        generated_at=datetime.now(timezone.utc),
    )
