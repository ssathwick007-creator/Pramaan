from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document
from app.models.extraction import DocumentExtractionRun
from app.models.transaction import Transaction, TransactionActivity
from app.models.verification import (
    VerificationFinding,
    VerificationLineComparison,
    VerificationRun,
)
from app.schemas.verification import (
    AffectedDocumentRef,
    VerificationFindingPublic,
    VerificationLineComparisonPublic,
    VerificationOverviewItem,
    VerificationOverviewResponse,
    VerificationRunDetailResponse,
    VerificationRunListResponse,
    VerificationRunSummary,
)
from app.services.auth_service import SessionContext
from app.services.transaction_service import _get_business_transaction, _require_write_role
from app.services.verification_rules import (
    DocEvidence,
    FieldEvidence,
    LineItemEvidence,
    TransactionContextInput,
    evaluate_cross_document_verification,
)


def _dec_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _build_input_snapshot(
    docs: list[Document],
    latest_runs_by_doc: dict[str, DocumentExtractionRun],
) -> dict:
    doc_entries = []
    for doc in sorted(docs, key=lambda d: d.id):
        run = latest_runs_by_doc.get(doc.id)
        doc_entries.append(
            {
                "document_id": doc.id,
                "version_number": doc.current_version_number,
                "sha256_hash": doc.sha256_hash,
                "extraction_run_id": run.id if run is not None else None,
                "extraction_updated_at": run.updated_at.isoformat() if run is not None else None,
            }
        )
    return {"documents": doc_entries}


def _compute_is_stale(
    run: VerificationRun,
    docs: list[Document],
    latest_runs_by_doc: dict[str, DocumentExtractionRun],
) -> bool:
    current = _build_input_snapshot(docs, latest_runs_by_doc)
    saved = run.input_snapshot_json or {}
    return saved.get("documents") != current.get("documents")


def _load_active_txn_docs_and_runs(
    db: Session,
    business_id: str,
    transaction_id: str,
) -> tuple[list[Document], dict[str, DocumentExtractionRun]]:
    docs = db.scalars(
        select(Document)
        .where(
            Document.business_id == business_id,
            Document.transaction_id == transaction_id,
            Document.deleted_at.is_(None),
        )
        .order_by(Document.created_at.asc())
    ).all()

    latest_runs_by_doc: dict[str, DocumentExtractionRun] = {}
    if docs:
        doc_ids = [d.id for d in docs]
        runs = db.scalars(
            select(DocumentExtractionRun)
            .options(
                selectinload(DocumentExtractionRun.fields),
                selectinload(DocumentExtractionRun.line_items),
            )
            .where(
                DocumentExtractionRun.business_id == business_id,
                DocumentExtractionRun.document_id.in_(doc_ids),
            )
            .order_by(desc(DocumentExtractionRun.created_at))
        ).all()

        doc_map = {d.id: d for d in docs}
        for r in runs:
            doc = doc_map.get(r.document_id)
            if doc is not None and r.version_number == doc.current_version_number:
                if r.document_id not in latest_runs_by_doc:
                    latest_runs_by_doc[r.document_id] = r

    return list(docs), latest_runs_by_doc


def _load_business_evidence_bulk(
    db: Session,
    business_id: str,
    *,
    include_verification_details: bool = False,
) -> tuple[
    dict[str, list[Document]],
    dict[str, dict[str, DocumentExtractionRun]],
    dict[str, VerificationRun],
]:
    """Batch-load all active docs, active extraction runs, and latest verification runs for a business."""
    all_docs = db.scalars(
        select(Document)
        .where(
            Document.business_id == business_id,
            Document.deleted_at.is_(None),
        )
        .order_by(Document.created_at.asc())
    ).all()

    docs_by_txn: dict[str, list[Document]] = {}
    doc_by_id: dict[str, Document] = {}
    for d in all_docs:
        docs_by_txn.setdefault(d.transaction_id, []).append(d)
        doc_by_id[d.id] = d

    latest_ext_by_txn: dict[str, dict[str, DocumentExtractionRun]] = {}
    if doc_by_id:
        ext_stmt = select(DocumentExtractionRun).where(
            DocumentExtractionRun.business_id == business_id,
            DocumentExtractionRun.document_id.in_(list(doc_by_id.keys())),
        )
        if include_verification_details:
            ext_stmt = ext_stmt.options(
                selectinload(DocumentExtractionRun.fields),
                selectinload(DocumentExtractionRun.line_items),
            )
        ext_runs = db.scalars(ext_stmt.order_by(desc(DocumentExtractionRun.created_at))).all()
        for r in ext_runs:
            doc = doc_by_id.get(r.document_id)
            if doc is not None and r.version_number == doc.current_version_number:
                txn_map = latest_ext_by_txn.setdefault(doc.transaction_id, {})
                if r.document_id not in txn_map:
                    txn_map[r.document_id] = r

    vr_stmt = select(VerificationRun).where(VerificationRun.business_id == business_id)
    if include_verification_details:
        vr_stmt = vr_stmt.options(
            selectinload(VerificationRun.findings),
            selectinload(VerificationRun.line_comparisons),
        )
    all_vruns = db.scalars(vr_stmt.order_by(desc(VerificationRun.created_at))).all()
    latest_vrun_by_txn: dict[str, VerificationRun] = {}
    for vr in all_vruns:
        if vr.transaction_id not in latest_vrun_by_txn:
            latest_vrun_by_txn[vr.transaction_id] = vr

    return docs_by_txn, latest_ext_by_txn, latest_vrun_by_txn


def _to_run_summary(run: VerificationRun, *, is_stale: bool) -> VerificationRunSummary:
    return VerificationRunSummary(
        id=run.id,
        transaction_id=run.transaction_id,
        overall_status=run.overall_status,  # type: ignore[arg-type]
        total_rules_checked=run.total_rules_checked,
        passed_count=run.passed_count,
        warning_count=run.warning_count,
        failed_count=run.failed_count,
        missing_count=run.missing_count,
        uncertain_count=run.uncertain_count,
        is_stale=is_stale,
        started_at=run.started_at,
        completed_at=run.completed_at,
        created_at=run.created_at,
    )


def _to_run_detail(run: VerificationRun, *, is_stale: bool) -> VerificationRunDetailResponse:
    summary = _to_run_summary(run, is_stale=is_stale)
    findings = [
        VerificationFindingPublic(
            id=f.id,
            rule_code=f.rule_code,
            finding_type=f.finding_type,
            severity=f.severity,  # type: ignore[arg-type]
            status=f.status,  # type: ignore[arg-type]
            title=f.title,
            expected_value=f.expected_value,
            actual_value=f.actual_value,
            variance_amount=_dec_str(f.variance_amount),
            affected_documents=[
                AffectedDocumentRef.model_validate(ref)
                for ref in (f.affected_documents_json or [])
                if isinstance(ref, dict)
            ],
            explanation=f.explanation,
            recommended_action=f.recommended_action,
            display_order=f.display_order,
        )
        for f in run.findings
    ]
    comparisons = [
        VerificationLineComparisonPublic(
            id=c.id,
            line_key=c.line_key,
            product_code=c.product_code,
            description=c.description,
            po_qty=_dec_str(c.po_qty),
            po_unit_price=_dec_str(c.po_unit_price),
            po_amount=_dec_str(c.po_amount),
            invoiced_qty=_dec_str(c.invoiced_qty),
            invoiced_unit_price=_dec_str(c.invoiced_unit_price),
            invoiced_amount=_dec_str(c.invoiced_amount),
            cumulative_delivered_qty=_dec_str(c.cumulative_delivered_qty),
            grn_received_qty=_dec_str(c.grn_received_qty),
            match_status=c.match_status,  # type: ignore[arg-type]
            notes=c.notes,
            source_refs=[
                AffectedDocumentRef.model_validate(ref)
                for ref in (c.source_refs_json or [])
                if isinstance(ref, dict)
            ],
            display_order=c.display_order,
        )
        for c in run.line_comparisons
    ]
    return VerificationRunDetailResponse(
        **summary.model_dump(),
        findings=findings,
        line_comparisons=comparisons,
    )


def run_transaction_verification(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> VerificationRunDetailResponse:
    """Execute deterministic cross-document rules on a transaction and persist findings."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    docs, latest_runs_by_doc = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)

    doc_evidences: list[DocEvidence] = []
    for doc in docs:
        ext_run = latest_runs_by_doc.get(doc.id)
        fields_map: dict[str, FieldEvidence] = {}
        line_items_list: list[LineItemEvidence] = []
        if ext_run is not None and ext_run.processing_status == "completed":
            for f in ext_run.fields:
                effective = f.corrected_value if f.corrected_value is not None else f.extracted_value
                fields_map[f.field_key] = FieldEvidence(
                    field_key=f.field_key,
                    field_label=f.field_label,
                    value=effective,
                    confidence=f.confidence,
                    review_status=f.review_status,
                    source_page=f.source_page,
                )
            for li in ext_run.line_items:
                line_items_list.append(
                    LineItemEvidence(
                        line_number=li.line_number,
                        product_code=li.product_code,
                        description=li.description,
                        quantity=li.quantity,
                        unit=li.unit,
                        unit_price=li.unit_price,
                        taxable_amount=li.taxable_amount,
                        gst_rate=li.gst_rate,
                        gst_amount=li.gst_amount,
                        total_amount=li.total_amount,
                        delivered_quantity=li.delivered_quantity,
                        received_quantity=li.received_quantity,
                        confidence=li.confidence,
                        review_status=li.review_status,
                        source_page=li.source_page,
                    )
                )

        doc_evidences.append(
            DocEvidence(
                document_id=doc.id,
                title=doc.title,
                category=doc.category,
                version_number=doc.current_version_number,
                extraction_run_id=ext_run.id if ext_run else None,
                extraction_status=ext_run.processing_status if ext_run else None,
                extraction_review_status=ext_run.review_status if ext_run else None,
                overall_confidence=ext_run.overall_confidence if ext_run else None,
                fields=fields_map,
                line_items=line_items_list,
            )
        )

    txn_input = TransactionContextInput(
        transaction_id=txn.id,
        transaction_code=txn.transaction_code,
        po_number=txn.po_number,
        po_date=txn.po_date,
        invoice_number=txn.invoice_number,
        invoice_date=txn.invoice_date,
        buyer_name=txn.buyer_name,
        buyer_gstin=txn.buyer_gstin,
        supplier_name=ctx.business.business_name,
        supplier_gstin=ctx.business.gstin,
        claimed_amount=txn.claimed_amount,
        currency=txn.currency,
    )

    settings = get_settings()
    started_at = datetime.now(timezone.utc)
    evaluation = evaluate_cross_document_verification(
        txn_input,
        doc_evidences,
        confidence_threshold=settings.extraction_low_confidence_threshold,
    )
    completed_at = datetime.now(timezone.utc)

    passed_count = sum(1 for f in evaluation.findings if f.status == "pass")
    warning_count = sum(1 for f in evaluation.findings if f.status == "warning")
    failed_count = sum(1 for f in evaluation.findings if f.status == "fail")
    missing_count = sum(1 for f in evaluation.findings if f.status == "missing")
    uncertain_count = sum(1 for f in evaluation.findings if f.status == "uncertain")

    vrun = VerificationRun(
        business_id=ctx.business.id,
        transaction_id=txn.id,
        triggered_by_user_id=ctx.user.id,
        overall_status=evaluation.overall_status,
        total_rules_checked=len(evaluation.findings),
        passed_count=passed_count,
        warning_count=warning_count,
        failed_count=failed_count,
        missing_count=missing_count,
        uncertain_count=uncertain_count,
        input_snapshot_json=_build_input_snapshot(docs, latest_runs_by_doc),
        started_at=started_at,
        completed_at=completed_at,
    )
    db.add(vrun)
    db.flush()

    for idx, finding in enumerate(evaluation.findings):
        db.add(
            VerificationFinding(
                verification_run_id=vrun.id,
                business_id=ctx.business.id,
                transaction_id=txn.id,
                rule_code=finding.rule_code,
                finding_type=finding.finding_type,
                severity=finding.severity,
                status=finding.status,
                title=finding.title[:200],
                expected_value=finding.expected_value,
                actual_value=finding.actual_value,
                variance_amount=finding.variance_amount,
                affected_documents_json=[ref.to_dict() for ref in finding.affected_documents],
                explanation=finding.explanation,
                recommended_action=finding.recommended_action,
                display_order=idx,
            )
        )

    for idx, comp in enumerate(evaluation.line_comparisons):
        db.add(
            VerificationLineComparison(
                verification_run_id=vrun.id,
                business_id=ctx.business.id,
                line_key=comp.line_key[:120],
                product_code=comp.product_code,
                description=comp.description,
                po_qty=comp.po_qty,
                po_unit_price=comp.po_unit_price,
                po_amount=comp.po_amount,
                invoiced_qty=comp.invoiced_qty,
                invoiced_unit_price=comp.invoiced_unit_price,
                invoiced_amount=comp.invoiced_amount,
                cumulative_delivered_qty=comp.cumulative_delivered_qty,
                grn_received_qty=comp.grn_received_qty,
                match_status=comp.match_status,
                notes=comp.notes,
                source_refs_json=[ref.to_dict() for ref in comp.source_refs],
                display_order=idx,
            )
        )

    db.add(
        TransactionActivity(
            transaction_id=txn.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="verification_run",
            summary=(
                f"Cross-document verification: {evaluation.overall_status.replace('_', ' ')} "
                f"({passed_count} passed, {failed_count} failed, {warning_count} warning, "
                f"{missing_count + uncertain_count} missing/uncertain)"
            ),
            changes_json={
                "verification_run_id": vrun.id,
                "overall_status": evaluation.overall_status,
                "failed_count": failed_count,
                "warning_count": warning_count,
            },
        )
    )
    txn.updated_at = completed_at
    db.commit()

    saved = db.scalar(
        select(VerificationRun)
        .options(
            selectinload(VerificationRun.findings),
            selectinload(VerificationRun.line_comparisons),
        )
        .where(VerificationRun.id == vrun.id, VerificationRun.business_id == ctx.business.id)
    )
    assert saved is not None
    return _to_run_detail(saved, is_stale=False)


def get_latest_transaction_verification(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> VerificationRunDetailResponse:
    """Return latest verification run for a transaction with live stale detection."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    run = db.scalar(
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
    if run is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No verification run has been executed for this transaction yet.",
        )

    docs, latest_runs_by_doc = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)
    is_stale = _compute_is_stale(run, docs, latest_runs_by_doc)
    return _to_run_detail(run, is_stale=is_stale)


def list_transaction_verifications(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
) -> VerificationRunListResponse:
    """List historical verification runs for a transaction."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    runs = db.scalars(
        select(VerificationRun)
        .where(
            VerificationRun.business_id == ctx.business.id,
            VerificationRun.transaction_id == txn.id,
        )
        .order_by(desc(VerificationRun.created_at))
    ).all()
    docs, latest_runs_by_doc = _load_active_txn_docs_and_runs(db, ctx.business.id, txn.id)
    return VerificationRunListResponse(
        transaction_id=txn.id,
        runs=[
            _to_run_summary(r, is_stale=_compute_is_stale(r, docs, latest_runs_by_doc))
            for r in runs
        ],
    )


def get_verification_overview(
    db: Session,
    ctx: SessionContext,
) -> VerificationOverviewResponse:
    """Business-wide verification overview listing all active/draft transactions and their verification status."""
    business_id = ctx.business.id
    txns = db.scalars(
        select(Transaction)
        .where(Transaction.business_id == business_id)
        .order_by(desc(Transaction.updated_at))
    ).all()

    docs_by_txn, latest_ext_by_txn, latest_vrun_by_txn = _load_business_evidence_bulk(
        db, business_id, include_verification_details=False
    )

    items: list[VerificationOverviewItem] = []
    verified_count = 0
    attention_count = 0
    mismatch_count = 0
    unverified_count = 0

    for txn in txns:
        docs = docs_by_txn.get(txn.id, [])
        latest_runs_by_doc = latest_ext_by_txn.get(txn.id, {})
        extracted_count = sum(
            1 for r in latest_runs_by_doc.values() if r.processing_status == "completed"
        )
        latest_run = latest_vrun_by_txn.get(txn.id)
        summary = (
            _to_run_summary(
                latest_run,
                is_stale=_compute_is_stale(latest_run, docs, latest_runs_by_doc),
            )
            if latest_run is not None
            else None
        )
        if summary is None:
            unverified_count += 1
        elif summary.overall_status == "verified":
            verified_count += 1
        elif summary.overall_status == "mismatch_detected":
            mismatch_count += 1
        else:
            attention_count += 1

        items.append(
            VerificationOverviewItem(
                transaction_id=txn.id,
                transaction_code=txn.transaction_code,
                transaction_title=txn.title,
                buyer_name=txn.buyer_name,
                claimed_amount=_dec_str(txn.claimed_amount) or "0.00",
                currency=txn.currency,
                transaction_status=txn.status,
                document_count=len(docs),
                extracted_document_count=extracted_count,
                latest_run=summary,
            )
        )

    return VerificationOverviewResponse(
        items=items,
        total_transactions=len(txns),
        verified_count=verified_count,
        attention_count=attention_count,
        mismatch_count=mismatch_count,
        unverified_count=unverified_count,
    )
