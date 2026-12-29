from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.transaction import (
    SortOrder,
    TransactionCreateRequest,
    TransactionDashboardAnalyticsResponse,
    TransactionDetailResponse,
    TransactionListResponse,
    TransactionSortBy,
    TransactionStatus,
    TransactionUpdateRequest,
)
from app.services.auth_service import SessionContext
from app.services.transaction_service import (
    archive_transaction,
    create_transaction,
    get_transaction_dashboard_analytics,
    get_transaction_detail,
    list_transactions,
    update_transaction,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


@router.post(
    "",
    response_model=TransactionDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a payment claim transaction for the active business",
)
def create_transaction_endpoint(
    payload: TransactionCreateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> TransactionDetailResponse:
    return create_transaction(db, ctx, payload)


@router.get(
    "",
    response_model=TransactionListResponse,
    summary="List transactions scoped to the active business",
)
def list_transactions_endpoint(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=120),
    status_filter: TransactionStatus | None = Query(default=None, alias="status"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    sort_by: TransactionSortBy = Query(default="created_at"),
    sort_order: SortOrder = Query(default="desc"),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionListResponse:
    return list_transactions(
        db,
        ctx,
        page=page,
        page_size=page_size,
        search=search,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_order=sort_order,
    )


@router.get(
    "/analytics",
    response_model=TransactionDashboardAnalyticsResponse,
    summary="Aggregated transaction metrics and time-series for supplier dashboard",
)
def transaction_analytics_endpoint(
    range_key: Literal["7d", "30d", "90d", "12m"] = Query(default="30d", alias="range"),
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionDashboardAnalyticsResponse:
    return get_transaction_dashboard_analytics(db, ctx, range_key=range_key)


@router.get(
    "/{transaction_id}",
    response_model=TransactionDetailResponse,
    summary="Get transaction details and activity timeline",
)
def get_transaction_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionDetailResponse:
    return get_transaction_detail(db, ctx, transaction_id)


@router.patch(
    "/{transaction_id}",
    response_model=TransactionDetailResponse,
    summary="Update a transaction for the active business",
)
def patch_transaction_endpoint(
    transaction_id: str,
    payload: TransactionUpdateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> TransactionDetailResponse:
    return update_transaction(db, ctx, transaction_id, payload)


@router.delete(
    "/{transaction_id}",
    response_model=TransactionDetailResponse,
    summary="Soft-archive a transaction for the active business",
)
def archive_transaction_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> TransactionDetailResponse:
    return archive_transaction(db, ctx, transaction_id)
