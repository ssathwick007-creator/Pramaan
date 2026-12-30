from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
import math
from pathlib import Path
import re

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import String, cast, desc, exists, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document, DocumentActivity, DocumentVersion
from app.models.extraction import DocumentExtractionRun, ExtractedField, ExtractedLineItem
from app.models.transaction import Transaction, TransactionActivity
from app.models.verification import VerificationRun
from app.schemas.document import (
    DOCUMENT_CATEGORY_LABELS,
    DocumentActivityPublic,
    DocumentCategory,
    DocumentCategoryCounts,
    DocumentDeleteResponse,
    DocumentDetailResponse,
    DocumentListResponse,
    DocumentQualityAssessment,
    DocumentSummary,
    DocumentVersionPublic,
)
from app.services.auth_service import SessionContext
from app.services.storage_service import (
    delete_storage_file,
    resolve_storage_path,
    save_uploaded_file,
)
from app.services.transaction_service import _get_business_transaction, _require_write_role


def _clean_title(raw_title: str | None, fallback_filename: str, category: str) -> str:
    if raw_title and raw_title.strip():
        cleaned = " ".join(raw_title.strip().split())
        if len(cleaned) < 2:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Document title must be at least 2 characters.",
            )
        return cleaned[:200]
    stem = Path(fallback_filename).stem.replace("_", " ").replace("-", " ").strip()
    if len(stem) >= 2:
        return stem[:200]
    return DOCUMENT_CATEGORY_LABELS.get(category, "Supporting Document")


def _clean_optional_text(raw: str | None, max_len: int = 2000) -> str | None:
    if raw is None:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    return cleaned[:max_len]


def _get_active_business_document(
    db: Session,
    business_id: str,
    document_id: str,
) -> Document:
    doc = db.scalar(
        select(Document)
        .options(
            selectinload(Document.transaction),
            selectinload(Document.uploaded_by),
            selectinload(Document.versions),
            selectinload(Document.activities),
            selectinload(Document.extraction_runs),
        )
        .where(
            Document.id == document_id,
            Document.business_id == business_id,
            Document.deleted_at.is_(None),
        )
    )
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    return doc


def _build_quality_assessments(
    db: Session,
    business_id: str,
    docs: list[Document],
) -> dict[str, DocumentQualityAssessment]:
    """Compute evidence quality assessments in two batched queries without claiming invalidity without proof."""
    if not docs:
        return {}

    conf_threshold = get_settings().extraction_low_confidence_threshold
    latest_run_by_doc_id: dict[str, object] = {}
    run_ids: list[str] = []
    hashes: set[str] = set()
    for d in docs:
        hashes.add(d.sha256_hash)
        lr = next(
            (r for r in d.extraction_runs if r.version_number == d.current_version_number),
            None,
        )
        if lr is not None:
            latest_run_by_doc_id[d.id] = lr
            run_ids.append(lr.id)

    low_conf_counts: dict[str, int] = {}
    if run_ids:
        field_rows = db.execute(
            select(
                ExtractedField.extraction_run_id,
                ExtractedField.confidence,
                ExtractedField.review_status,
                ExtractedField.extracted_value,
                ExtractedField.corrected_value,
            ).where(ExtractedField.extraction_run_id.in_(run_ids))
        ).all()
        for rid, conf, rev_st, ext_val, corr_val in field_rows:
            effective = corr_val if corr_val is not None else ext_val
            is_uncertain = rev_st == "rejected" or (
                rev_st == "pending"
                and effective is not None
                and (conf is None or float(conf) < conf_threshold)
            )
            if is_uncertain:
                s_rid = str(rid)
                low_conf_counts[s_rid] = low_conf_counts.get(s_rid, 0) + 1

    # Detect cross-transaction duplicate file hashes within the same workspace
    dup_by_hash: dict[str, list[tuple[str, str]]] = {}
    if hashes:
        hash_rows = db.execute(
            select(Document.sha256_hash, Document.transaction_id, Transaction.transaction_code)
            .join(Transaction, Document.transaction_id == Transaction.id)
            .where(
                Document.business_id == business_id,
                Document.deleted_at.is_(None),
                Document.sha256_hash.in_(list(hashes)),
            )
        ).all()
        for sha, tid, tcode in hash_rows:
            dup_by_hash.setdefault(str(sha), []).append((str(tid), str(tcode)))

    assessments: dict[str, DocumentQualityAssessment] = {}
    for d in docs:
        lr = latest_run_by_doc_id.get(d.id)
        other_txns = [
            tcode
            for tid, tcode in dup_by_hash.get(d.sha256_hash, [])
            if tid != d.transaction_id
        ]
        is_dup_other = len(other_txns) > 0
        dup_code = other_txns[0] if other_txns else None

        reasons: list[str] = []
        if is_dup_other and dup_code:
            reasons.append(f"Identical file hash also attached to {dup_code}.")

        if lr is None or getattr(lr, "processing_status", None) in {"pending", "processing"}:
            reasons.append("AI extraction has not completed yet.")
            assessments[d.id] = DocumentQualityAssessment(
                grade="pending",
                reasons=reasons,
                duplicate_in_other_transaction=is_dup_other,
                duplicate_transaction_code=dup_code,
            )
            continue

        proc_status = getattr(lr, "processing_status", None)
        if proc_status == "failed":
            err_msg = getattr(lr, "error_message", None)
            reasons.append(err_msg or "Text or structured field extraction failed.")
            assessments[d.id] = DocumentQualityAssessment(
                grade="failed",
                reasons=reasons,
                duplicate_in_other_transaction=is_dup_other,
                duplicate_transaction_code=dup_code,
                reupload_recommended=True,
            )
            continue

        missing_list = list(getattr(lr, "missing_fields_json", None) or [])
        missing_count = len(missing_list)
        low_conf_count = low_conf_counts.get(lr.id, 0)
        overall_conf = getattr(lr, "overall_confidence", None)
        ext_method = (getattr(lr, "extraction_method", None) or "").lower()
        ocr_used = bool(getattr(lr, "ocr_used", False)) or ("ocr" in ext_method)

        if missing_count > 0:
            reasons.append(f"{missing_count} expected key field(s) missing.")
        if low_conf_count > 0:
            reasons.append(f"{low_conf_count} extracted field(s) have low confidence.")
        if overall_conf is not None and float(overall_conf) < 0.70:
            reasons.append(
                f"Overall extraction confidence is {round(float(overall_conf) * 100)}%."
            )

        reupload_rec = (
            (overall_conf is not None and float(overall_conf) < 0.65)
            or (ocr_used and missing_count >= 3 and low_conf_count >= 2)
        )
        if reupload_rec:
            reasons.append("Consider uploading a clearer scan or original digital PDF.")

        if reupload_rec:
            grade = "low_quality"
        elif missing_count > 0 or low_conf_count > 0 or is_dup_other:
            grade = "needs_review"
        else:
            reasons.append("Clear text extraction with no missing key fields.")
            grade = "good"

        assessments[d.id] = DocumentQualityAssessment(
            grade=grade,  # type: ignore[arg-type]
            reasons=reasons,
            missing_mandatory_count=missing_count,
            low_confidence_count=low_conf_count,
            duplicate_in_other_transaction=is_dup_other,
            duplicate_transaction_code=dup_code,
            reupload_recommended=reupload_rec,
        )

    return assessments


def _to_summary(
    doc: Document,
    *,
    verification_status: str | None = None,
    quality_assessment: DocumentQualityAssessment | None = None,
) -> DocumentSummary:
    txn = doc.transaction
    uploader_name = doc.uploaded_by.full_name if doc.uploaded_by is not None else None
    if uploader_name is None and doc.versions:
        uploader_name = doc.versions[0].uploaded_by_name
    latest_run = next(
        (r for r in doc.extraction_runs if r.version_number == doc.current_version_number),
        None,
    )
    return DocumentSummary(
        id=doc.id,
        transaction_id=doc.transaction_id,
        transaction_code=txn.transaction_code if txn is not None else "",
        transaction_title=txn.title if txn is not None else "",
        buyer_name=txn.buyer_name if txn is not None else "",
        category=doc.category,  # type: ignore[arg-type]
        document_status=doc.document_status,  # type: ignore[arg-type]
        title=doc.title,
        notes=doc.notes,
        current_version_number=doc.current_version_number,
        original_filename=doc.original_filename,
        detected_mime_type=doc.detected_mime_type,
        file_size_bytes=doc.file_size_bytes,
        sha256_hash=doc.sha256_hash,
        uploaded_by_name=uploader_name,
        latest_extraction_run_id=latest_run.id if latest_run is not None else None,
        latest_extraction_status=latest_run.processing_status if latest_run is not None else None,
        latest_extraction_review_status=latest_run.review_status if latest_run is not None else None,
        latest_extraction_confidence=latest_run.overall_confidence if latest_run is not None else None,
        verification_status=verification_status,
        quality_assessment=quality_assessment,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


def _to_detail(
    doc: Document,
    *,
    verification_status: str | None = None,
    quality_assessment: DocumentQualityAssessment | None = None,
) -> DocumentDetailResponse:
    summary = _to_summary(
        doc,
        verification_status=verification_status,
        quality_assessment=quality_assessment,
    )
    return DocumentDetailResponse(
        **summary.model_dump(),
        versions=[DocumentVersionPublic.model_validate(v) for v in doc.versions],
        activities=[DocumentActivityPublic.model_validate(a) for a in doc.activities],
    )


def _build_category_counts(db: Session, business_id: str, transaction_id: str | None = None) -> DocumentCategoryCounts:
    filters = [Document.business_id == business_id, Document.deleted_at.is_(None)]
    if transaction_id is not None:
        filters.append(Document.transaction_id == transaction_id)
    rows = db.execute(
        select(Document.category, func.count(Document.id))
        .where(*filters)
        .group_by(Document.category)
    ).all()
    counts = {category: int(count) for category, count in rows}
    po = counts.get("purchase_order", 0)
    inv = counts.get("tax_invoice", 0)
    dc = counts.get("delivery_challan", 0)
    grn = counts.get("goods_receipt_note", 0)
    other = counts.get("other", 0)
    return DocumentCategoryCounts(
        all=po + inv + dc + grn + other,
        purchase_order=po,
        tax_invoice=inv,
        delivery_challan=dc,
        goods_receipt_note=grn,
        other=other,
    )


def upload_transaction_document(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    *,
    file: UploadFile,
    category: DocumentCategory,
    title: str | None = None,
    notes: str | None = None,
) -> DocumentDetailResponse:
    """Validate, securely store, and attach an evidence document to a transaction."""
    _require_write_role(ctx)
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    if txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Documents cannot be uploaded to an archived transaction.",
        )

    stored = save_uploaded_file(
        file,
        business_id=ctx.business.id,
        transaction_id=txn.id,
    )

    try:
        duplicate = db.scalar(
            select(Document).where(
                Document.business_id == ctx.business.id,
                Document.transaction_id == txn.id,
                Document.sha256_hash == stored.sha256_hash,
                Document.deleted_at.is_(None),
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This exact file already exists on the transaction as '{duplicate.title}'.",
            )

        clean_title = _clean_title(title, stored.original_filename, category)
        clean_notes = _clean_optional_text(notes, max_len=2000)
        cat_label = DOCUMENT_CATEGORY_LABELS.get(category, "Supporting Document")

        doc = Document(
            business_id=ctx.business.id,
            transaction_id=txn.id,
            category=category,
            document_status="uploaded",
            title=clean_title,
            notes=clean_notes,
            current_version_number=1,
            original_filename=stored.original_filename,
            detected_mime_type=stored.detected_mime_type,
            file_size_bytes=stored.file_size_bytes,
            sha256_hash=stored.sha256_hash,
            storage_key=stored.storage_key,
            uploaded_by_user_id=ctx.user.id,
        )
        db.add(doc)
        db.flush()

        db.add(
            DocumentVersion(
                document_id=doc.id,
                business_id=ctx.business.id,
                version_number=1,
                original_filename=stored.original_filename,
                detected_mime_type=stored.detected_mime_type,
                file_size_bytes=stored.file_size_bytes,
                sha256_hash=stored.sha256_hash,
                storage_key=stored.storage_key,
                replace_reason=None,
                uploaded_by_user_id=ctx.user.id,
                uploaded_by_name=ctx.user.full_name,
            )
        )
        db.add(
            DocumentActivity(
                document_id=doc.id,
                transaction_id=txn.id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="uploaded",
                summary=f"Uploaded {cat_label}: {stored.original_filename} (v1)",
                metadata_json={
                    "category": category,
                    "version": 1,
                    "mime_type": stored.detected_mime_type,
                    "size_bytes": stored.file_size_bytes,
                },
            )
        )
        db.add(
            TransactionActivity(
                transaction_id=txn.id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="document_uploaded",
                summary=f"Uploaded {cat_label} '{clean_title}' ({stored.original_filename})",
                changes_json={
                    "document_id": doc.id,
                    "category": category,
                    "version": 1,
                },
            )
        )
        txn.updated_at = datetime.now(timezone.utc)
        db.commit()
    except HTTPException:
        db.rollback()
        delete_storage_file(stored.storage_key)
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        delete_storage_file(stored.storage_key)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save document metadata.",
        ) from exc

    return get_document_detail(db, ctx, doc.id)


def list_transaction_documents(
    db: Session,
    ctx: SessionContext,
    transaction_id: str,
    *,
    category: DocumentCategory | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> DocumentListResponse:
    """List active documents belonging to a specific transaction in the active business."""
    txn = _get_business_transaction(db, ctx.business.id, transaction_id)
    return list_business_documents(
        db,
        ctx,
        transaction_id=txn.id,
        category=category,
        search=search,
        page=page,
        page_size=page_size,
    )


def _latest_verification_status_by_txn(
    db: Session,
    business_id: str,
    txn_ids: list[str] | None = None,
) -> dict[str, str]:
    stmt = select(VerificationRun.transaction_id, VerificationRun.overall_status).where(
        VerificationRun.business_id == business_id
    )
    if txn_ids is not None:
        if not txn_ids:
            return {}
        stmt = stmt.where(VerificationRun.transaction_id.in_(txn_ids))
    rows = db.execute(stmt.order_by(desc(VerificationRun.created_at))).all()
    latest: dict[str, str] = {}
    for tid, vstatus in rows:
        s_tid = str(tid)
        if s_tid not in latest:
            latest[s_tid] = str(vstatus)
    return latest


def list_business_documents(
    db: Session,
    ctx: SessionContext,
    *,
    transaction_id: str | None = None,
    category: DocumentCategory | None = None,
    search: str | None = None,
    verification_status: str | None = None,
    quality_grade: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> DocumentListResponse:
    """List active documents scoped strictly to the authenticated business workspace with intelligent search & filters."""
    business_id = ctx.business.id
    filters = [
        Document.business_id == business_id,
        Document.deleted_at.is_(None),
    ]
    if transaction_id is not None:
        filters.append(Document.transaction_id == transaction_id)
    if category is not None:
        filters.append(Document.category == category)

    need_txn_join = False
    if search and search.strip():
        need_txn_join = True
        raw_search = search.strip()
        term = f"%{raw_search}%"

        extracted_field_match = exists(
            select(ExtractedField.id)
            .join(
                DocumentExtractionRun,
                ExtractedField.extraction_run_id == DocumentExtractionRun.id,
            )
            .where(
                DocumentExtractionRun.document_id == Document.id,
                DocumentExtractionRun.version_number == Document.current_version_number,
                DocumentExtractionRun.processing_status == "completed",
                or_(
                    ExtractedField.extracted_value.ilike(term),
                    ExtractedField.corrected_value.ilike(term),
                ),
            )
        )
        extracted_line_match = exists(
            select(ExtractedLineItem.id)
            .join(
                DocumentExtractionRun,
                ExtractedLineItem.extraction_run_id == DocumentExtractionRun.id,
            )
            .where(
                DocumentExtractionRun.document_id == Document.id,
                DocumentExtractionRun.version_number == Document.current_version_number,
                DocumentExtractionRun.processing_status == "completed",
                or_(
                    ExtractedLineItem.product_code.ilike(term),
                    ExtractedLineItem.description.ilike(term),
                ),
            )
        )

        search_clauses = [
            Document.title.ilike(term),
            Document.original_filename.ilike(term),
            Transaction.transaction_code.ilike(term),
            Transaction.title.ilike(term),
            Transaction.buyer_name.ilike(term),
            Transaction.buyer_gstin.ilike(term),
            Transaction.po_number.ilike(term),
            Transaction.invoice_number.ilike(term),
            extracted_field_match,
            extracted_line_match,
        ]

        numeric_candidate = re.sub(r"[₹$€£,\s]", "", raw_search)
        if re.fullmatch(r"\d+(?:\.\d{1,2})?", numeric_candidate):
            try:
                num_val = Decimal(numeric_candidate)
                search_clauses.append(Transaction.claimed_amount == num_val)
            except InvalidOperation:
                pass
            search_clauses.append(cast(Transaction.claimed_amount, String).ilike(f"%{numeric_candidate}%"))

        filters.append(or_(*search_clauses))

    list_stmt = select(Document).options(
        selectinload(Document.transaction),
        selectinload(Document.uploaded_by),
        selectinload(Document.extraction_runs),
    )
    if need_txn_join:
        list_stmt = list_stmt.join(Transaction, Document.transaction_id == Transaction.id)

    ver_filter = verification_status.strip().lower() if verification_status else None
    qual_filter = quality_grade.strip().lower() if quality_grade else None

    if ver_filter or qual_filter:
        all_rows = list(
            db.scalars(
                list_stmt.where(*filters).order_by(desc(Document.updated_at), desc(Document.created_at))
            ).all()
        )
        ver_by_txn = _latest_verification_status_by_txn(
            db,
            business_id,
            list({r.transaction_id for r in all_rows}),
        )
        assessments = _build_quality_assessments(db, business_id, all_rows)
        filtered_rows: list[Document] = []
        for row in all_rows:
            row_ver = ver_by_txn.get(row.transaction_id) or "unverified"
            if ver_filter and row_ver != ver_filter:
                continue
            qa = assessments.get(row.id)
            if qual_filter and (qa is None or qa.grade != qual_filter):
                continue
            filtered_rows.append(row)

        total = len(filtered_rows)
        total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
        paged_rows = filtered_rows[(page - 1) * page_size : page * page_size]
    else:
        count_stmt = select(func.count(Document.id))
        if need_txn_join:
            count_stmt = count_stmt.join(Transaction, Document.transaction_id == Transaction.id)
        total = db.scalar(count_stmt.where(*filters)) or 0
        total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
        paged_rows = list(
            db.scalars(
                list_stmt.where(*filters)
                .order_by(desc(Document.updated_at), desc(Document.created_at))
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
        )
        assessments = _build_quality_assessments(db, business_id, paged_rows)
        ver_by_txn = _latest_verification_status_by_txn(
            db,
            business_id,
            list({r.transaction_id for r in paged_rows}),
        )

    return DocumentListResponse(
        items=[
            _to_summary(
                row,
                verification_status=ver_by_txn.get(row.transaction_id),
                quality_assessment=assessments.get(row.id),
            )
            for row in paged_rows
        ],
        total=int(total),
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        category_counts=_build_category_counts(db, business_id, transaction_id=transaction_id),
        max_file_size_bytes=get_settings().max_document_size_bytes,
    )


def get_document_detail(
    db: Session,
    ctx: SessionContext,
    document_id: str,
) -> DocumentDetailResponse:
    """Return metadata, version history, and activity log for one active document."""
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    assessments = _build_quality_assessments(db, ctx.business.id, [doc])
    ver_by_txn = _latest_verification_status_by_txn(db, ctx.business.id, [doc.transaction_id])
    return _to_detail(
        doc,
        verification_status=ver_by_txn.get(doc.transaction_id),
        quality_assessment=assessments.get(doc.id),
    )


def get_document_content_file(
    db: Session,
    ctx: SessionContext,
    document_id: str,
    *,
    version_number: int | None = None,
) -> tuple[Path, str, str]:
    """Resolve verified file path, MIME type, and filename for preview/download."""
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    storage_key = doc.storage_key
    mime_type = doc.detected_mime_type
    filename = doc.original_filename

    if version_number is not None:
        matched_version = next(
            (v for v in doc.versions if v.version_number == version_number),
            None,
        )
        if matched_version is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Document version not found.",
            )
        storage_key = matched_version.storage_key
        mime_type = matched_version.detected_mime_type
        filename = matched_version.original_filename

    file_path = resolve_storage_path(storage_key)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored document file is unavailable.",
        )
    return file_path, mime_type, filename


def replace_document_file(
    db: Session,
    ctx: SessionContext,
    document_id: str,
    *,
    file: UploadFile,
    title: str | None = None,
    notes: str | None = None,
    replace_reason: str | None = None,
) -> DocumentDetailResponse:
    """Replace a document's active file while preserving immutable version history."""
    _require_write_role(ctx)
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    txn = doc.transaction
    if txn is not None and txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Documents on an archived transaction cannot be replaced.",
        )

    stored = save_uploaded_file(
        file,
        business_id=ctx.business.id,
        transaction_id=doc.transaction_id,
    )

    try:
        duplicate = db.scalar(
            select(Document).where(
                Document.business_id == ctx.business.id,
                Document.transaction_id == doc.transaction_id,
                Document.sha256_hash == stored.sha256_hash,
                Document.deleted_at.is_(None),
            )
        )
        if duplicate is not None:
            if duplicate.id == doc.id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Replacement file is identical to the current active version.",
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"This exact file already exists on the transaction as '{duplicate.title}'.",
            )

        next_version = doc.current_version_number + 1
        clean_reason = _clean_optional_text(replace_reason, max_len=255)
        if title is not None and title.strip():
            doc.title = _clean_title(title, stored.original_filename, doc.category)
        if notes is not None:
            doc.notes = _clean_optional_text(notes, max_len=2000)

        doc.current_version_number = next_version
        doc.document_status = "uploaded"
        doc.original_filename = stored.original_filename
        doc.detected_mime_type = stored.detected_mime_type
        doc.file_size_bytes = stored.file_size_bytes
        doc.sha256_hash = stored.sha256_hash
        doc.storage_key = stored.storage_key
        doc.uploaded_by_user_id = ctx.user.id

        db.add(
            DocumentVersion(
                document_id=doc.id,
                business_id=ctx.business.id,
                version_number=next_version,
                original_filename=stored.original_filename,
                detected_mime_type=stored.detected_mime_type,
                file_size_bytes=stored.file_size_bytes,
                sha256_hash=stored.sha256_hash,
                storage_key=stored.storage_key,
                replace_reason=clean_reason,
                uploaded_by_user_id=ctx.user.id,
                uploaded_by_name=ctx.user.full_name,
            )
        )
        reason_suffix = f" ({clean_reason})" if clean_reason else ""
        db.add(
            DocumentActivity(
                document_id=doc.id,
                transaction_id=doc.transaction_id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="replaced",
                summary=f"Replaced file with {stored.original_filename} (v{next_version}){reason_suffix}",
                metadata_json={
                    "version": next_version,
                    "replace_reason": clean_reason,
                    "mime_type": stored.detected_mime_type,
                    "size_bytes": stored.file_size_bytes,
                },
            )
        )
        db.add(
            TransactionActivity(
                transaction_id=doc.transaction_id,
                business_id=ctx.business.id,
                actor_user_id=ctx.user.id,
                actor_name_snapshot=ctx.user.full_name,
                action="document_replaced",
                summary=f"Updated '{doc.title}' to v{next_version} ({stored.original_filename})",
                changes_json={
                    "document_id": doc.id,
                    "category": doc.category,
                    "version": next_version,
                },
            )
        )
        if txn is not None:
            txn.updated_at = datetime.now(timezone.utc)
        db.commit()
    except HTTPException:
        db.rollback()
        delete_storage_file(stored.storage_key)
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        delete_storage_file(stored.storage_key)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to replace document.",
        ) from exc

    return get_document_detail(db, ctx, doc.id)


def delete_document(
    db: Session,
    ctx: SessionContext,
    document_id: str,
) -> DocumentDeleteResponse:
    """Soft-delete document metadata, log audit activity, and remove private stored files."""
    _require_write_role(ctx)
    doc = _get_active_business_document(db, ctx.business.id, document_id)
    txn = doc.transaction
    if txn is not None and txn.status == "archived":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Documents on an archived transaction cannot be deleted.",
        )

    storage_keys_to_remove = {doc.storage_key}
    for version in doc.versions:
        storage_keys_to_remove.add(version.storage_key)

    now = datetime.now(timezone.utc)
    doc.deleted_at = now
    doc.document_status = "archived"

    cat_label = DOCUMENT_CATEGORY_LABELS.get(doc.category, "Supporting Document")
    db.add(
        DocumentActivity(
            document_id=doc.id,
            transaction_id=doc.transaction_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="deleted",
            summary=f"Removed {cat_label} '{doc.title}' ({doc.original_filename})",
            metadata_json={"category": doc.category, "last_version": doc.current_version_number},
        )
    )
    db.add(
        TransactionActivity(
            transaction_id=doc.transaction_id,
            business_id=ctx.business.id,
            actor_user_id=ctx.user.id,
            actor_name_snapshot=ctx.user.full_name,
            action="document_deleted",
            summary=f"Removed {cat_label} '{doc.title}'",
            changes_json={"document_id": doc.id, "category": doc.category},
        )
    )
    if txn is not None:
        txn.updated_at = now

    try:
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to delete document.",
        ) from exc

    for key in storage_keys_to_remove:
        delete_storage_file(key)

    return DocumentDeleteResponse(
        id=doc.id,
        transaction_id=doc.transaction_id,
        deleted=True,
        message=f"'{doc.title}' has been removed.",
    )
