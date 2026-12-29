from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.auth import BusinessPublic
from app.schemas.business import BusinessUpdateRequest
from app.services.auth_service import (
    SessionContext,
    build_business_public,
    update_business_profile,
)

router = APIRouter(prefix="/business", tags=["business"])


@router.get(
    "/me",
    response_model=BusinessPublic,
    summary="Get active business profile scoped to the authenticated user",
)
def get_my_business(
    ctx: SessionContext = Depends(get_current_session_context),
) -> BusinessPublic:
    return build_business_public(ctx.business)


@router.patch(
    "/me",
    response_model=BusinessPublic,
    summary="Update active business onboarding and profile details",
)
def patch_my_business(
    payload: BusinessUpdateRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> BusinessPublic:
    business = update_business_profile(db, ctx, payload)
    return build_business_public(business)
