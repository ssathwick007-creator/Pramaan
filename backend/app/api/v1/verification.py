from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.verification import (
    VerificationOverviewResponse,
    VerificationRunDetailResponse,
    VerificationRunListResponse,
)
from app.services.auth_service import SessionContext
from app.services.verification_service import (
    get_latest_transaction_verification,
    get_verification_overview,
    list_transaction_verifications,
    run_transaction_verification,
)

router = APIRouter(tags=["verification"])


@router.post(
    "/transactions/{transaction_id}/verify",
    response_model=VerificationRunDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Execute deterministic cross-document verification across transaction documents",
)
def verify_transaction_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> VerificationRunDetailResponse:
    return run_transaction_verification(db, ctx, transaction_id)


@router.get(
    "/transactions/{transaction_id}/verification",
    response_model=VerificationRunDetailResponse,
    summary="Get the latest cross-document verification run, findings, and 3-way line comparison",
)
def get_transaction_verification_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> VerificationRunDetailResponse:
    return get_latest_transaction_verification(db, ctx, transaction_id)


@router.get(
    "/transactions/{transaction_id}/verifications",
    response_model=VerificationRunListResponse,
    summary="List historical verification runs for a transaction",
)
def list_transaction_verifications_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> VerificationRunListResponse:
    return list_transaction_verifications(db, ctx, transaction_id)


@router.get(
    "/verification/overview",
    response_model=VerificationOverviewResponse,
    summary="List transactions and their latest verification status across the business",
)
def get_verification_overview_endpoint(
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> VerificationOverviewResponse:
    return get_verification_overview(db, ctx)
