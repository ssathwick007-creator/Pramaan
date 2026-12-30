from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.auth import LogoutResponse
from app.schemas.followup import (
    PaymentFollowUpCreateRequest,
    PaymentFollowUpListResponse,
    PaymentFollowUpPublic,
    PaymentFollowUpUpdateRequest,
    TransactionTimelineResponse,
)
from app.services.auth_service import SessionContext
from app.services.followup_service import (
    create_transaction_followup,
    delete_transaction_followup,
    list_business_followups,
    list_transaction_followups,
    update_transaction_followup,
)
from app.services.timeline_service import get_transaction_timeline

router = APIRouter(tags=["followups"])


@router.get(
    "/followups",
    response_model=PaymentFollowUpListResponse,
    summary="List business-wide payment follow-ups and overdue reminders",
)
def get_business_followups_endpoint(
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> PaymentFollowUpListResponse:
    return list_business_followups(db, ctx, status_filter=status_filter, limit=limit)


@router.get(
    "/transactions/{transaction_id}/followups",
    response_model=PaymentFollowUpListResponse,
    summary="List payment follow-ups for a transaction",
)
def list_transaction_followups_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> PaymentFollowUpListResponse:
    return list_transaction_followups(db, ctx, transaction_id)


@router.post(
    "/transactions/{transaction_id}/followups",
    response_model=PaymentFollowUpPublic,
    status_code=status.HTTP_201_CREATED,
    summary="Log a payment follow-up activity or reminder",
)
def create_transaction_followup_endpoint(
    transaction_id: str,
    payload: PaymentFollowUpCreateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> PaymentFollowUpPublic:
    return create_transaction_followup(db, ctx, transaction_id, payload)


@router.patch(
    "/transactions/{transaction_id}/followups/{followup_id}",
    response_model=PaymentFollowUpPublic,
    summary="Update payment follow-up status or notes",
)
def update_transaction_followup_endpoint(
    transaction_id: str,
    followup_id: str,
    payload: PaymentFollowUpUpdateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> PaymentFollowUpPublic:
    return update_transaction_followup(db, ctx, transaction_id, followup_id, payload)


@router.delete(
    "/transactions/{transaction_id}/followups/{followup_id}",
    response_model=LogoutResponse,
    summary="Delete a payment follow-up activity",
)
def delete_transaction_followup_endpoint(
    transaction_id: str,
    followup_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    delete_transaction_followup(db, ctx, transaction_id, followup_id)
    return LogoutResponse(message="Follow-up deleted.")


@router.get(
    "/transactions/{transaction_id}/timeline",
    response_model=TransactionTimelineResponse,
    summary="Get unified chronological timeline across documents, verification, corrections, and follow-ups",
)
def get_transaction_timeline_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionTimelineResponse:
    return get_transaction_timeline(db, ctx, transaction_id)
