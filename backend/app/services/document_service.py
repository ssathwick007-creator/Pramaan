from __future__ import annotations

from datetime import datetime, timezone
import math
from pathlib import Path

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import desc, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.models.document import Document, DocumentActivity, DocumentVersion
from app.models.transaction import Transaction, TransactionActivity
from app.schemas.document import (
    DOCUMENT_CATEGORY_LABELS,
    DocumentActivityPublic,
    DocumentCategory,
    DocumentCategoryCounts,
    DocumentDeleteResponse,
    DocumentDetailResponse,
    DocumentListResponse,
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


def _to_summary(doc: Document) -> DocumentSummary:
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
        created_at=doc.created_at,
        updated_at=doc.updated_at,
    )


def _to_detail(doc: Document) -> DocumentDetailResponse:
    summary = _to_summary(doc)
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


def list_business_documents(
    db: Session,
    ctx: SessionContext,
    *,
    transaction_id: str | None = None,
    category: DocumentCategory | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> DocumentListResponse:
    """List active documents scoped strictly to the authenticated business workspace."""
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
        term = f"%{search.strip()}%"
        filters.append(
            or_(
                Document.title.ilike(term),
                Document.original_filename.ilike(term),
                Transaction.transaction_code.ilike(term),
                Transaction.title.ilike(term),
                Transaction.buyer_name.ilike(term),
                Transaction.po_number.ilike(term),
                Transaction.invoice_number.ilike(term),
            )
        )

    count_stmt = select(func.count(Document.id))
    list_stmt = select(Document).options(
        selectinload(Document.transaction),
        selectinload(Document.uploaded_by),
        selectinload(Document.extraction_runs),
    )
    if need_txn_join:
        count_stmt = count_stmt.join(Transaction, Document.transaction_id == Transaction.id)
        list_stmt = list_stmt.join(Transaction, Document.transaction_id == Transaction.id)

    total = db.scalar(count_stmt.where(*filters)) or 0
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1

    rows = db.scalars(
        list_stmt.where(*filters)
        .order_by(desc(Document.updated_at), desc(Document.created_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return DocumentListResponse(
        items=[_to_summary(row) for row in rows],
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
    return _to_detail(doc)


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
