from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import logging
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document, DocumentActivity
from app.models.extraction import (
    DocumentExtractionRun,
    ExtractedField,
    ExtractedLineItem,
    ExtractionReviewEvent,
)
from app.schemas.extraction import (
    AIExtractedFieldItem,
    AIStructuredExtractionPayload,
    BulkRunReviewRequest,
    ExtractedFieldPublic,
    ExtractedLineItemPublic,
    ExtractionPageSummary,
    ExtractionReviewEventPublic,
    ExtractionRunDetailResponse,
    ExtractionRunListResponse,
    ExtractionRunSummary,
    FieldReviewUpdateRequest,
    LineItemReviewUpdateRequest,
)
from app.services.ai_extraction_service import (
    AIExtractionProviderError,
    extract_structured_fields_with_gemini,
)
from app.services.auth_service import SessionContext
from app.services.document_service import _get_active_business_document
from app.services.document_text_service import PreparedDocumentContent, extract_document_content
from app.services.storage_service import resolve_storage_path
from app.services.transaction_service import _require_write_role

logger = logging.getLogger(__name__)

# Ordered field metadata specs mapping AI payload attributes to display groups & types
_FIELD_SPECS: list[tuple[str, str, str, str]] = [
    ("document_number", "header", "Document Number", "string"),
    ("document_date", "header", "Document Date", "date"),
    ("po_reference", "header", "Purchase Order Reference", "string"),
    ("invoice_reference", "header", "Invoice Reference", "string"),
    ("payment_terms", "header", "Payment Terms", "string"),
    ("supplier_name", "parties", "Supplier Name", "string"),
    ("supplier_gstin", "parties", "Supplier GSTIN", "string"),
    ("supplier_address", "parties", "Supplier Address", "string"),
    ("buyer_name", "parties", "Buyer Name", "string"),
    ("buyer_gstin", "parties", "Buyer GSTIN", "string"),
    ("buyer_address", "parties", "Buyer Address", "string"),
    ("currency", "amounts", "Currency", "currency"),
    ("taxable_amount", "amounts", "Taxable Amount", "decimal"),
    ("cgst_amount", "amounts", "CGST Amount", "decimal"),
    ("sgst_amount", "amounts", "SGST Amount", "decimal"),
    ("igst_amount", "amounts", "IGST Amount", "decimal"),
    ("gst_total", "amounts", "Total GST", "decimal"),
    ("grand_total", "amounts", "Grand Total", "decimal"),
    ("delivery_date", "logistics", "Delivery / Receipt Date", "date"),
    ("vehicle_number", "logistics", "Vehicle Number", "string"),
    ("eway_bill_number", "logistics", "E-Way Bill Number", "string"),
    ("total_delivered_quantity", "logistics", "Total Delivered Quantity", "decimal"),
    ("total_received_quantity", "logistics", "Total Received Quantity", "decimal"),
]

_KEY_FIELDS_BY_CATEGORY: dict[str, list[str]] = {
    "purchase_order": ["document_number", "document_date", "buyer_name", "supplier_name", "grand_total"],
    "tax_invoice": [
        "document_number",
        "document_date",
        "supplier_name",
        "buyer_name",
        "taxable_amount",
        "grand_total",
    ],
    "delivery_challan": [
        "document_number",
        "document_date",
        "po_reference",
        "total_delivered_quantity",
    ],
    "goods_receipt_note": [
        "document_number",
        "document_date",
        "po_reference",
        "total_received_quantity",
    ],
    "other": ["document_number", "document_date"],
}


def _decimal_str(value: Decimal | None) -> str | None:
    if value is None:
        return None
    normalized = format(value, "f")
    if "." in normalized:
        normalized = normalized.rstrip("0").rstrip(".")
    return normalized or "0"


def _field_to_public(field: ExtractedField) -> ExtractedFieldPublic:
    effective = field.corrected_value if field.corrected_value is not None else field.extracted_value
    return ExtractedFieldPublic(
        id=field.id,
        field_group=field.field_group,
        field_key=field.field_key,
        field_label=field.field_label,
        value_type=field.value_type,
        extracted_value=field.extracted_value,
        corrected_value=field.corrected_value,
        effective_value=effective,
        confidence=field.confidence,
        source_page=field.source_page,
        source_snippet=field.source_snippet,
        review_status=field.review_status,  # type: ignore[arg-type]
        review_note=field.review_note,
        reviewed_at=field.reviewed_at,
        display_order=field.display_order,
    )


def _line_item_to_public(item: ExtractedLineItem) -> ExtractedLineItemPublic:
    return ExtractedLineItemPublic(
        id=item.id,
        line_number=item.line_number,
        product_code=item.product_code,
        description=item.description,
        quantity=_decimal_str(item.quantity),
        unit=item.unit,
        unit_price=_decimal_str(item.unit_price),
        taxable_amount=_decimal_str(item.taxable_amount),
        gst_rate=_decimal_str(item.gst_rate),
        gst_amount=_decimal_str(item.gst_amount),
        total_amount=_decimal_str(item.total_amount),
        delivered_quantity=_decimal_str(item.delivered_quantity),
        received_quantity=_decimal_str(item.received_quantity),
        confidence=item.confidence,
        source_page=item.source_page,
        source_snippet=item.source_snippet,
        original_payload_json=item.original_payload_json,
        review_status=item.review_status,  # type: ignore[arg-type]
        reviewed_at=item.reviewed_at,
    )


def _run_to_summary(run: DocumentExtractionRun) -> ExtractionRunSummary:
    return ExtractionRunSummary(
        id=run.id,
        document_id=run.document_id,
        transaction_id=run.transaction_id,
        version_number=run.version_number,
        document_category=run.document_category,
        processing_status=run.processing_status,  # type: ignore[arg-type]
        review_status=run.review_status,  # type: ignore[arg-type]
        extraction_method=run.extraction_method,
        ai_provider=run.ai_provider,
        ai_model=run.ai_model,
        page_count=run.page_count,
        overall_confidence=run.overall_confidence,
        missing_fields=list(run.missing_fields_json or []),
        error_message=run.error_message,
        attempt_count=run.attempt_count,
        started_at=run.started_at,
        completed_at=run.completed_at,
        reviewed_at=run.reviewed_at,
        created_at=run.created_at,
        updated_at=run.updated_at,
    )


def _run_to_detail(run: DocumentExtractionRun) -> ExtractionRunDetailResponse:
    summary = _run_to_summary(run)
    pages = [
        ExtractionPageSummary.model_validate(item)
        for item in (run.page_texts_json or [])
        if isinstance(item, dict)
    ]
    return ExtractionRunDetailResponse(
        **summary.model_dump(),
        raw_extracted_text=run.raw_extracted_text,
        page_summaries=pages,
        fields=[_field_to_public(f) for f in run.fields],
        line_items=[_line_item_to_public(li) for li in run.line_items],
        review_events=[ExtractionReviewEventPublic.model_validate(e) for e in run.review_events],
    )


def _get_business_extraction_run(
    db: Session,
    business_id: str,
    run_id: str,
) -> DocumentExtractionRun:
    run = db.scalar(
        select(DocumentExtractionRun)
        .options(
            selectinload(DocumentExtractionRun.fields),
            selectinload(DocumentExtractionRun.line_items),
            selectinload(DocumentExtractionRun.review_events),
            selectinload(DocumentExtractionRun.document).selectinload(Document.transaction),
        )
        .where(
            DocumentExtractionRun.id == run_id,
            DocumentExtractionRun.business_id == business_id,
        )
    )
    if run is None or run.document is None or run.document.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Extraction run not found.",
        )
    return run


def _evaluate_run_metrics(
    payload: AIStructuredExtractionPayload,
    category: str,
    low_conf_threshold: float,
) -> tuple[float, list[str], str]:
    confidences: list[float] = []
    field_values: dict[str, str | None] = {}
    has_low_confidence = False

    for key, _group, _label, _vtype in _FIELD_SPECS:
        item: AIExtractedFieldItem = getattr(payload, key)
        field_values[key] = item.value
        if item.value is not None:
            confidences.append(item.confidence)
            if item.confidence < low_conf_threshold:
                has_low_confidence = True

    for li in payload.line_items:
        confidences.append(li.confidence)
        if li.confidence < low_conf_threshold:
            has_low_confidence = True

    overall = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
    required_keys = _KEY_FIELDS_BY_CATEGORY.get(category, _KEY_FIELDS_BY_CATEGORY["other"])
    missing_fields = [k for k in required_keys if field_values.get(k) is None]

    if overall < low_conf_threshold or has_low_confidence or bool(missing_fields) or not confidences:
        review_status = "needs_review"
    else:
        review_status = "pending_review"

    return overall, missing_fields, review_status


def _recompute_run_review_status(run: DocumentExtractionRun) -> None:
    """Recompute run review_status cleanly after individual field or line-item reviews."""
    field_statuses = [f.review_status for f in run.fields]
    item_statuses = [li.review_status for li in run.line_items]
    all_statuses = field_statuses + item_statuses

    if not all_statuses:
        return
    if any(st == "rejected" for st in all_statuses):
        run.review_status = "needs_review"
        if run.document is not None and run.version_number == run.document.current_version_number:
            run.document.document_status = "needs_review"
        return

    all_resolved = all(st in {"accepted", "corrected"} for st in all_statuses)
    if all_resolved:
        run.review_status = "accepted"
        run.reviewed_at = datetime.now(timezone.utc)
        if run.document is not None and run.version_number == run.document.current_version_number:
            run.document.document_status = "reviewed"


def run_document_extraction(
    db: Session,
    ctx: SessionContext,
    document_id: str,
    *,
    force_reprocess: bool = False,
) -> ExtractionRunDetailResponse:
    """
    Execute or reuse structured document extraction for the active version of a document.
    Releases SQLite write locks before OCR and Gemini HTTP calls to prevent contention.
    """
    _require_write_role(ctx)
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    if doc.transaction is not None and doc.transaction.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Documents belonging to an archived transaction cannot be extracted.",
        )

    existing_runs = db.scalars(
        select(DocumentExtractionRun)
        .options(
            selectinload(DocumentExtractionRun.fields),
            selectinload(DocumentExtractionRun.line_items),
            selectinload(DocumentExtractionRun.review_events),
        )
        .where(
            DocumentExtractionRun.business_id == ctx.business.id,
            DocumentExtractionRun.document_id == doc.id,
            DocumentExtractionRun.version_number == doc.current_version_number,
        )
        .order_by(desc(DocumentExtractionRun.created_at))
    ).all()

    if any(r.processing_status == "processing" for r in existing_runs):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Extraction is already in progress for this document version.",
        )

    if not force_reprocess:
        completed = next((r for r in existing_runs if r.processing_status == "completed"), None)
        if completed is not None:
            return _run_to_detail(completed)

    file_path = resolve_storage_path(doc.storage_key)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored document file is unavailable for processing.",
        )

    active_version = next(
        (v for v in doc.versions if v.version_number == doc.current_version_number),
        None,
    )
    settings = get_settings()
    now = datetime.now(timezone.utc)

    run = DocumentExtractionRun(
        business_id=ctx.business.id,
        transaction_id=doc.transaction_id,
        document_id=doc.id,
        document_version_id=active_version.id if active_version is not None else None,
        version_number=doc.current_version_number,
        sha256_hash=doc.sha256_hash,
        document_category=doc.category,
        processing_status="processing",
        review_status="pending_review",
        ai_provider="gemini",
        ai_model=settings.gemini_model,
        triggered_by_user_id=ctx.user.id,
        started_at=now,
    )
    doc.document_status = "processing"
    db.add(run)
    db.flush()

    db.add(
        ExtractionReviewEvent(
            extraction_run_id=run.id,
            document_id=doc.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="extraction_started",
            summary=(
                f"Started extraction for v{doc.current_version_number} ({doc.original_filename})"
                + (" [reprocess]" if force_reprocess else "")
            ),
        )
    )
    db.commit()
    run_id = run.id
    doc_category = doc.category
    doc_mime = doc.detected_mime_type
    doc_filename = doc.original_filename

    # Phase B: Run PyMuPDF/OCR + Gemini outside SQLite write transaction
    prepared: PreparedDocumentContent | None = None
    try:
        prepared = extract_document_content(file_path, doc_mime)
        payload, raw_json, attempt_count = extract_structured_fields_with_gemini(
            prepared,
            category=doc_category,
            original_filename=doc_filename,
        )
    except ValueError as exc:
        _record_failed_run(
            db,
            ctx,
            run_id=run_id,
            document_id=doc.id,
            prepared=prepared,
            error_message=str(exc),
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except AIExtractionProviderError as exc:
        _record_failed_run(
            db,
            ctx,
            run_id=run_id,
            document_id=doc.id,
            prepared=prepared,
            error_message=exc.message,
        )
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    except Exception as exc:
        logger.exception("Unexpected document extraction failure for doc %s: %s", doc.id, exc)
        _record_failed_run(
            db,
            ctx,
            run_id=run_id,
            document_id=doc.id,
            prepared=prepared,
            error_message="Document processing failed unexpectedly. Please retry.",
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document processing failed unexpectedly.",
        ) from exc

    # Phase C: Persist validated structured fields, line items, and audit events atomically
    run = _get_business_extraction_run(db, ctx.business.id, run_id)
    doc = run.document
    overall_conf, missing_fields, review_status = _evaluate_run_metrics(
        payload,
        doc_category,
        settings.extraction_low_confidence_threshold,
    )

    completed_at = datetime.now(timezone.utc)
    run.processing_status = "completed"
    run.review_status = review_status
    run.extraction_method = prepared.extraction_method
    run.page_count = prepared.page_count
    run.raw_extracted_text = prepared.combined_text
    run.page_texts_json = prepared.page_summaries
    run.ai_raw_response_json = raw_json
    run.missing_fields_json = missing_fields
    run.overall_confidence = overall_conf
    run.attempt_count = attempt_count
    run.error_message = None
    run.completed_at = completed_at

    for idx, (key, group, label, value_type) in enumerate(_FIELD_SPECS):
        field_item: AIExtractedFieldItem = getattr(payload, key)
        db.add(
            ExtractedField(
                extraction_run_id=run.id,
                business_id=ctx.business.id,
                document_id=doc.id,
                field_group=group,
                field_key=key,
                field_label=label,
                value_type=value_type,
                extracted_value=field_item.value,
                corrected_value=None,
                confidence=field_item.confidence if field_item.value is not None else 0.0,
                source_page=field_item.source_page,
                source_snippet=field_item.source_snippet,
                review_status="pending",
                display_order=idx,
            )
        )

    for idx, li in enumerate(payload.line_items, start=1):
        line_num = li.line_number if li.line_number >= 1 else idx
        original_snapshot = {
            "line_number": line_num,
            "product_code": li.product_code,
            "description": li.description,
            "quantity": _decimal_str(li.quantity),
            "unit": li.unit,
            "unit_price": _decimal_str(li.unit_price),
            "taxable_amount": _decimal_str(li.taxable_amount),
            "gst_rate": _decimal_str(li.gst_rate),
            "gst_amount": _decimal_str(li.gst_amount),
            "total_amount": _decimal_str(li.total_amount),
            "delivered_quantity": _decimal_str(li.delivered_quantity),
            "received_quantity": _decimal_str(li.received_quantity),
        }
        db.add(
            ExtractedLineItem(
                extraction_run_id=run.id,
                business_id=ctx.business.id,
                document_id=doc.id,
                line_number=line_num,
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
                source_page=li.source_page,
                source_snippet=li.source_snippet,
                original_payload_json=original_snapshot,
                review_status="pending",
            )
        )

    doc.document_status = "needs_review" if review_status == "needs_review" else "extracted"
    doc.updated_at = completed_at

    db.add(
        ExtractionReviewEvent(
            extraction_run_id=run.id,
            document_id=doc.id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="extraction_completed",
            summary=(
                f"Completed extraction via {prepared.extraction_method} "
                f"(confidence {round(overall_conf * 100)}%, {len(payload.line_items)} line items)"
            ),
            metadata_json={
                "extraction_method": prepared.extraction_method,
                "overall_confidence": overall_conf,
                "missing_fields": missing_fields,
                "review_status": review_status,
            },
        )
    )
    db.add(
        DocumentActivity(
            document_id=doc.id,
            transaction_id=doc.transaction_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="extracted",
            summary=(
                f"Extracted structured fields from v{doc.current_version_number} "
                f"({round(overall_conf * 100)}% confidence)"
            ),
            metadata_json={"run_id": run.id, "review_status": review_status},
        )
    )
    db.commit()

    return _run_to_detail(_get_business_extraction_run(db, ctx.business.id, run.id))


def _record_failed_run(
    db: Session,
    ctx: SessionContext,
    *,
    run_id: str,
    document_id: str,
    prepared: PreparedDocumentContent | None,
    error_message: str,
) -> None:
    try:
        db.rollback()
        run = _get_business_extraction_run(db, ctx.business.id, run_id)
        now = datetime.now(timezone.utc)
        run.processing_status = "failed"
        run.review_status = "needs_review"
        run.error_message = error_message[:500]
        run.completed_at = now
        if prepared is not None:
            run.extraction_method = prepared.extraction_method
            run.page_count = prepared.page_count
            run.raw_extracted_text = prepared.combined_text
            run.page_texts_json = prepared.page_summaries
        if run.document is not None:
            run.document.document_status = "extraction_failed"
            run.document.updated_at = now
        db.add(
            ExtractionReviewEvent(
                extraction_run_id=run.id,
                document_id=document_id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="extraction_failed",
                summary=error_message[:400],
            )
        )
        db.commit()
    except SQLAlchemyError:
        db.rollback()


def get_latest_document_extraction(
    db: Session,
    ctx: SessionContext,
    document_id: str,
) -> ExtractionRunDetailResponse:
    """Return the most recent extraction run for the active document version."""
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    run = db.scalar(
        select(DocumentExtractionRun)
        .options(
            selectinload(DocumentExtractionRun.fields),
            selectinload(DocumentExtractionRun.line_items),
            selectinload(DocumentExtractionRun.review_events),
        )
        .where(
            DocumentExtractionRun.business_id == ctx.business.id,
            DocumentExtractionRun.document_id == doc.id,
            DocumentExtractionRun.version_number == doc.current_version_number,
        )
        .order_by(desc(DocumentExtractionRun.created_at))
    )
    if run is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No extraction run exists for the active document version yet.",
        )
    return _run_to_detail(run)


def get_extraction_run_detail(
    db: Session,
    ctx: SessionContext,
    run_id: str,
) -> ExtractionRunDetailResponse:
    """Retrieve any historical or active extraction run scoped to the authenticated business."""
    run = _get_business_extraction_run(db, ctx.business.id, run_id)
    return _run_to_detail(run)


def list_document_extractions(
    db: Session,
    ctx: SessionContext,
    document_id: str,
) -> ExtractionRunListResponse:
    """List all extraction runs across versions for an active document."""
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    runs = db.scalars(
        select(DocumentExtractionRun)
        .where(
            DocumentExtractionRun.business_id == ctx.business.id,
            DocumentExtractionRun.document_id == doc.id,
        )
        .order_by(desc(DocumentExtractionRun.created_at))
    ).all()
    return ExtractionRunListResponse(
        document_id=doc.id,
        runs=[_run_to_summary(r) for r in runs],
    )


def update_extracted_field(
    db: Session,
    ctx: SessionContext,
    run_id: str,
    field_id: str,
    payload: FieldReviewUpdateRequest,
) -> ExtractionRunDetailResponse:
    """Accept, correct, or reject an extracted scalar field with audit history."""
    _require_write_role(ctx)
    run = _get_business_extraction_run(db, ctx.business.id, run_id)
    if run.document is not None and run.document.transaction is not None and run.document.transaction.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archived transactions cannot be modified.",
        )

    field = next((f for f in run.fields if f.id == field_id), None)
    if field is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extracted field not found.")

    now = datetime.now(timezone.utc)
    if payload.review_status == "corrected":
        cleaned_override = payload.corrected_value.strip() if payload.corrected_value is not None else None
        field.corrected_value = cleaned_override if cleaned_override else None
    elif payload.review_status == "accepted" and "corrected_value" in payload.model_fields_set:
        cleaned_override = payload.corrected_value.strip() if payload.corrected_value is not None else None
        field.corrected_value = cleaned_override if cleaned_override else None

    field.review_status = payload.review_status
    field.review_note = payload.review_note.strip() if payload.review_note else None
    field.reviewed_by_user_id = ctx.user.id
    field.reviewed_at = now
    run.updated_at = now

    _recompute_run_review_status(run)

    effective_val = field.corrected_value if field.corrected_value is not None else field.extracted_value
    db.add(
        ExtractionReviewEvent(
            extraction_run_id=run.id,
            document_id=run.document_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="field_updated",
            summary=f"Marked '{field.field_label}' as {payload.review_status} ({effective_val or 'empty'})",
            metadata_json={
                "field_key": field.field_key,
                "review_status": payload.review_status,
                "corrected_value": field.corrected_value,
            },
        )
    )
    db.commit()
    return _run_to_detail(_get_business_extraction_run(db, ctx.business.id, run.id))


def update_extracted_line_item(
    db: Session,
    ctx: SessionContext,
    run_id: str,
    item_id: str,
    payload: LineItemReviewUpdateRequest,
) -> ExtractionRunDetailResponse:
    """Accept, correct, or reject an extracted line item while preserving AI snapshot."""
    _require_write_role(ctx)
    run = _get_business_extraction_run(db, ctx.business.id, run_id)
    if run.document is not None and run.document.transaction is not None and run.document.transaction.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archived transactions cannot be modified.",
        )

    item = next((li for li in run.line_items if li.id == item_id), None)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extracted line item not found.")

    provided = payload.model_fields_set
    for attr in (
        "product_code",
        "description",
        "quantity",
        "unit",
        "unit_price",
        "taxable_amount",
        "gst_rate",
        "gst_amount",
        "total_amount",
        "delivered_quantity",
        "received_quantity",
    ):
        if attr in provided:
            setattr(item, attr, getattr(payload, attr))

    now = datetime.now(timezone.utc)
    item.review_status = payload.review_status
    item.reviewed_by_user_id = ctx.user.id
    item.reviewed_at = now
    run.updated_at = now

    _recompute_run_review_status(run)

    db.add(
        ExtractionReviewEvent(
            extraction_run_id=run.id,
            document_id=run.document_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="line_item_updated",
            summary=f"Marked line #{item.line_number} as {payload.review_status}",
            metadata_json={"line_number": item.line_number, "review_status": payload.review_status},
        )
    )
    db.commit()
    return _run_to_detail(_get_business_extraction_run(db, ctx.business.id, run.id))


def apply_bulk_run_review(
    db: Session,
    ctx: SessionContext,
    run_id: str,
    payload: BulkRunReviewRequest,
) -> ExtractionRunDetailResponse:
    """Accept all pending/extracted values or reject an entire extraction run for reprocessing."""
    _require_write_role(ctx)
    run = _get_business_extraction_run(db, ctx.business.id, run_id)
    if run.processing_status != "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only completed extraction runs can be reviewed.",
        )
    if run.document is not None and run.document.transaction is not None and run.document.transaction.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archived transactions cannot be modified.",
        )

    now = datetime.now(timezone.utc)
    if payload.decision == "accept_all":
        for f in run.fields:
            if f.review_status == "pending":
                f.review_status = "accepted"
                f.reviewed_by_user_id = ctx.user.id
                f.reviewed_at = now
        for li in run.line_items:
            if li.review_status == "pending":
                li.review_status = "accepted"
                li.reviewed_by_user_id = ctx.user.id
                li.reviewed_at = now
        run.review_status = "accepted"
        run.reviewed_by_user_id = ctx.user.id
        run.reviewed_at = now
        if run.document is not None and run.version_number == run.document.current_version_number:
            run.document.document_status = "reviewed"
            run.document.updated_at = now
        action_name = "run_accepted"
        summary = "Accepted all extracted fields for human review"
    else:
        run.review_status = "rejected"
        run.reviewed_by_user_id = ctx.user.id
        run.reviewed_at = now
        if run.document is not None and run.version_number == run.document.current_version_number:
            run.document.document_status = "needs_review"
            run.document.updated_at = now
        action_name = "run_rejected"
        summary = "Rejected extraction output for reprocessing"

    run.updated_at = now

    if payload.note:
        summary = f"{summary} ({payload.note.strip()})"

    db.add(
        ExtractionReviewEvent(
            extraction_run_id=run.id,
            document_id=run.document_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action=action_name,
            summary=summary[:400],
        )
    )
    db.add(
        DocumentActivity(
            document_id=run.document_id,
            transaction_id=run.transaction_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action=action_name,
            summary=summary[:400],
            metadata_json={"run_id": run.id},
        )
    )
    db.commit()
    return _run_to_detail(_get_business_extraction_run(db, ctx.business.id, run.id))
