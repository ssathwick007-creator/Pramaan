from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.readiness import ReadinessOverviewResponse, TransactionReadinessResponse
from app.services.auth_service import SessionContext
from app.services.readiness_service import (
    get_readiness_overview,
    get_transaction_readiness,
    record_transaction_readiness_assessment,
)

router = APIRouter(tags=["readiness"])


@router.get(
    "/readiness/overview",
    response_model=ReadinessOverviewResponse,
    summary="Retrieve live deterministic evidence readiness overview across workspace transactions",
)
def get_readiness_overview_endpoint(
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> ReadinessOverviewResponse:
    return get_readiness_overview(db, ctx)


@router.get(
    "/transactions/{transaction_id}/readiness",
    response_model=TransactionReadinessResponse,
    summary="Retrieve deterministic evidence readiness assessment and history for a transaction",
)
def get_transaction_readiness_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> TransactionReadinessResponse:
    return get_transaction_readiness(db, ctx, transaction_id)


@router.post(
    "/transactions/{transaction_id}/readiness/assess",
    response_model=TransactionReadinessResponse,
    status_code=status.HTTP_200_OK,
    summary="Evaluate and persist a historical Evidence Readiness assessment checkpoint",
)
def record_transaction_readiness_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> TransactionReadinessResponse:
    return record_transaction_readiness_assessment(db, ctx, transaction_id)
