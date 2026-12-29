from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.extraction import (
    BulkRunReviewRequest,
    ExtractDocumentRequest,
    ExtractionRunDetailResponse,
    ExtractionRunListResponse,
    FieldReviewUpdateRequest,
    LineItemReviewUpdateRequest,
)
from app.services.auth_service import SessionContext
from app.services.extraction_service import (
    apply_bulk_run_review,
    get_extraction_run_detail,
    get_latest_document_extraction,
    list_document_extractions,
    run_document_extraction,
    update_extracted_field,
    update_extracted_line_item,
)

router = APIRouter(tags=["extractions"])


@router.post(
    "/documents/{document_id}/extract",
    response_model=ExtractionRunDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Run AI-assisted structured extraction on the active document version",
)
def extract_document_endpoint(
    document_id: str,
    payload: ExtractDocumentRequest | None = None,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    force_reprocess = payload.force_reprocess if payload is not None else False
    return run_document_extraction(
        db,
        ctx,
        document_id,
        force_reprocess=force_reprocess,
    )


@router.get(
    "/documents/{document_id}/extraction",
    response_model=ExtractionRunDetailResponse,
    summary="Retrieve the latest extraction run, fields, line items, and review events",
)
def get_document_extraction_endpoint(
    document_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    return get_latest_document_extraction(db, ctx, document_id)


@router.get(
    "/documents/{document_id}/extractions",
    response_model=ExtractionRunListResponse,
    summary="List historical extraction runs across versions of a document",
)
def list_document_extractions_endpoint(
    document_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> ExtractionRunListResponse:
    return list_document_extractions(db, ctx, document_id)


@router.get(
    "/extractions/{run_id}",
    response_model=ExtractionRunDetailResponse,
    summary="Retrieve a specific historical or active extraction run",
)
def get_extraction_run_endpoint(
    run_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    return get_extraction_run_detail(db, ctx, run_id)


@router.patch(
    "/extractions/{run_id}/fields/{field_id}",
    response_model=ExtractionRunDetailResponse,
    summary="Accept, edit, or reject an extracted scalar field",
)
def update_extracted_field_endpoint(
    run_id: str,
    field_id: str,
    payload: FieldReviewUpdateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    return update_extracted_field(db, ctx, run_id, field_id, payload)


@router.patch(
    "/extractions/{run_id}/line-items/{item_id}",
    response_model=ExtractionRunDetailResponse,
    summary="Accept, edit, or reject an extracted line item",
)
def update_extracted_line_item_endpoint(
    run_id: str,
    item_id: str,
    payload: LineItemReviewUpdateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    return update_extracted_line_item(db, ctx, run_id, item_id, payload)


@router.post(
    "/extractions/{run_id}/review",
    response_model=ExtractionRunDetailResponse,
    summary="Accept all pending extractions or reject an extraction run",
)
def bulk_review_extraction_endpoint(
    run_id: str,
    payload: BulkRunReviewRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ExtractionRunDetailResponse:
    return apply_bulk_run_review(db, ctx, run_id, payload)
