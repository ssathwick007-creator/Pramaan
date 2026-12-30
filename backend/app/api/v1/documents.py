from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.document import (
    DocumentCategory,
    DocumentDeleteResponse,
    DocumentDetailResponse,
    DocumentListResponse,
)
from app.services.auth_service import SessionContext
from app.services.document_service import (
    delete_document,
    get_document_content_file,
    get_document_detail,
    list_business_documents,
    list_transaction_documents,
    replace_document_file,
    upload_transaction_document,
)

router = APIRouter(tags=["documents"])


@router.post(
    "/transactions/{transaction_id}/documents",
    response_model=DocumentDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and attach an evidence document to a transaction",
)
def upload_transaction_document_endpoint(
    transaction_id: str,
    file: UploadFile = File(...),
    category: DocumentCategory = Form(...),
    title: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> DocumentDetailResponse:
    return upload_transaction_document(
        db,
        ctx,
        transaction_id,
        file=file,
        category=category,
        title=title,
        notes=notes,
    )


@router.get(
    "/transactions/{transaction_id}/documents",
    response_model=DocumentListResponse,
    summary="List evidence documents attached to a transaction",
)
def list_transaction_documents_endpoint(
    transaction_id: str,
    category: DocumentCategory | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> DocumentListResponse:
    return list_transaction_documents(
        db,
        ctx,
        transaction_id,
        category=category,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/documents",
    response_model=DocumentListResponse,
    summary="List evidence documents across the authenticated business workspace",
)
def list_business_documents_endpoint(
    transaction_id: str | None = Query(default=None),
    category: DocumentCategory | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    verification_status: str | None = Query(default=None, max_length=40),
    quality_grade: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> DocumentListResponse:
    return list_business_documents(
        db,
        ctx,
        transaction_id=transaction_id,
        category=category,
        search=search,
        verification_status=verification_status,
        quality_grade=quality_grade,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/documents/{document_id}",
    response_model=DocumentDetailResponse,
    summary="Get document metadata, version history, and activity log",
)
def get_document_detail_endpoint(
    document_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> DocumentDetailResponse:
    return get_document_detail(db, ctx, document_id)


@router.get(
    "/documents/{document_id}/content",
    summary="Securely preview or download an authenticated document file",
)
def get_document_content_endpoint(
    document_id: str,
    download: bool = Query(default=False),
    version: int | None = Query(default=None, ge=1),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> FileResponse:
    file_path, mime_type, filename = get_document_content_file(
        db,
        ctx,
        document_id,
        version_number=version,
    )
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        filename=filename,
        content_disposition_type=disposition,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.post(
    "/documents/{document_id}/replace",
    response_model=DocumentDetailResponse,
    summary="Replace an existing document file while retaining version history",
)
def replace_document_endpoint(
    document_id: str,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    replace_reason: str | None = Form(default=None),
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> DocumentDetailResponse:
    return replace_document_file(
        db,
        ctx,
        document_id,
        file=file,
        title=title,
        notes=notes,
        replace_reason=replace_reason,
    )


@router.delete(
    "/documents/{document_id}",
    response_model=DocumentDeleteResponse,
    summary="Remove a document from the active transaction workspace",
)
def delete_document_endpoint(
    document_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> DocumentDeleteResponse:
    return delete_document(db, ctx, document_id)
