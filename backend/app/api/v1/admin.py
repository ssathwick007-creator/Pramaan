from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_admin_context,
    get_current_admin_session_allow_reset,
    get_db,
    require_admin_csrf,
    require_admin_csrf_allow_reset,
)
from app.api.v1.auth import (
    _clear_admin_auth_cookies,
    _get_client_ip,
    _set_admin_auth_cookies,
)
from app.schemas.admin import (
    AdminAuditLogListResponse,
    AdminBusinessDetailResponse,
    AdminBusinessItem,
    AdminBusinessListResponse,
    AdminBusinessStatusUpdateRequest,
    AdminLoginRequest,
    AdminOverviewResponse,
    AdminPasswordChangeRequest,
    AdminSessionResponse,
    AdminSystemHealthResponse,
    AdminUserDetailResponse,
    AdminUserItem,
    AdminUserListResponse,
    AdminUserStatusUpdateRequest,
)
from app.schemas.auth import LogoutResponse
from app.services.admin_service import (
    get_admin_business_detail,
    get_admin_overview,
    get_admin_system_health,
    get_admin_user_detail,
    list_admin_audit_logs,
    list_admin_businesses,
    list_admin_users,
    update_business_status,
    update_user_status,
)
from app.services.auth_service import (
    AdminSessionContext,
    authenticate_admin,
    build_admin_auth_response,
    change_admin_password,
    revoke_session,
)

router = APIRouter(prefix="/admin", tags=["admin"])


@router.post(
    "/auth/login",
    response_model=AdminSessionResponse,
    summary="Authenticate Super Admin and start isolated admin session",
)
def admin_login(
    payload: AdminLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AdminSessionResponse:
    ctx, raw_token = authenticate_admin(
        db=db,
        email=str(payload.email),
        password=payload.password,
        remember_me=payload.remember_me,
        client_ip=_get_client_ip(request),
    )
    _set_admin_auth_cookies(
        response,
        raw_token,
        ctx.session.csrf_token,
        remember_me=payload.remember_me,
    )
    return build_admin_auth_response(ctx)


@router.post(
    "/auth/logout",
    response_model=LogoutResponse,
    summary="Revoke active Super Admin session and clear cookies",
)
def admin_logout(
    response: Response,
    ctx: AdminSessionContext = Depends(require_admin_csrf_allow_reset),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    revoke_session(db, ctx.session)
    _clear_admin_auth_cookies(response)
    return LogoutResponse(message="Administrator signed out successfully.")


@router.get(
    "/auth/me",
    response_model=AdminSessionResponse,
    summary="Get authenticated Super Admin session details",
)
def admin_me(
    ctx: AdminSessionContext = Depends(get_current_admin_session_allow_reset),
) -> AdminSessionResponse:
    return build_admin_auth_response(ctx)


@router.post(
    "/auth/change-password",
    response_model=AdminSessionResponse,
    summary="Rotate Super Admin password (required on temporary initial password)",
)
def admin_change_password(
    payload: AdminPasswordChangeRequest,
    request: Request,
    ctx: AdminSessionContext = Depends(require_admin_csrf_allow_reset),
    db: Session = Depends(get_db),
) -> AdminSessionResponse:
    updated_ctx = change_admin_password(
        db=db,
        ctx=ctx,
        current_password=payload.current_password,
        new_password=payload.new_password,
        client_ip=_get_client_ip(request),
    )
    return build_admin_auth_response(updated_ctx)


@router.get(
    "/overview",
    response_model=AdminOverviewResponse,
    summary="Platform-wide metrics, growth trends, distributions, and activity overview",
)
def admin_overview(
    range_key: Literal["7d", "30d", "90d", "12m"] = Query(default="30d", alias="range"),
    activity_category: str | None = Query(default=None),
    activity_limit: int = Query(default=20, ge=1, le=50),
    activity_offset: int = Query(default=0, ge=0),
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminOverviewResponse:
    return get_admin_overview(
        db,
        range_key=range_key,
        activity_category=activity_category,
        activity_limit=activity_limit,
        activity_offset=activity_offset,
    )


@router.get(
    "/users",
    response_model=AdminUserListResponse,
    summary="List platform users across workspaces",
)
def admin_list_users(
    search: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status"),
    role_filter: str | None = Query(default=None, alias="role"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminUserListResponse:
    return list_admin_users(
        db=db,
        search=search,
        status_filter=status_filter,
        role_filter=role_filter,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/users/{user_id}",
    response_model=AdminUserDetailResponse,
    summary="Inspect account metadata, active session count, and governance events",
)
def admin_get_user_detail(
    user_id: str,
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminUserDetailResponse:
    return get_admin_user_detail(db, user_id)


@router.patch(
    "/users/{user_id}/status",
    response_model=AdminUserItem,
    summary="Activate or suspend a platform user account",
)
def admin_update_user_status(
    user_id: str,
    payload: AdminUserStatusUpdateRequest,
    request: Request,
    ctx: AdminSessionContext = Depends(require_admin_csrf),
    db: Session = Depends(get_db),
) -> AdminUserItem:
    return update_user_status(
        db=db,
        admin_ctx=ctx,
        target_user_id=user_id,
        new_status=payload.status,
        reason=payload.reason,
        client_ip=_get_client_ip(request),
    )


@router.get(
    "/businesses",
    response_model=AdminBusinessListResponse,
    summary="List registered MSME business workspaces",
)
def admin_list_businesses(
    search: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status"),
    onboarding_filter: str | None = Query(default=None, alias="onboarding"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminBusinessListResponse:
    return list_admin_businesses(
        db=db,
        search=search,
        status_filter=status_filter,
        onboarding_filter=onboarding_filter,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/businesses/{business_id}",
    response_model=AdminBusinessDetailResponse,
    summary="Inspect workspace profile, members, and recent platform activity",
)
def admin_get_business_detail(
    business_id: str,
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminBusinessDetailResponse:
    return get_admin_business_detail(db, business_id)


@router.patch(
    "/businesses/{business_id}/status",
    response_model=AdminBusinessItem,
    summary="Activate or suspend a business workspace",
)
def admin_update_business_status(
    business_id: str,
    payload: AdminBusinessStatusUpdateRequest,
    request: Request,
    ctx: AdminSessionContext = Depends(require_admin_csrf),
    db: Session = Depends(get_db),
) -> AdminBusinessItem:
    return update_business_status(
        db=db,
        admin_ctx=ctx,
        business_id=business_id,
        new_status=payload.status,
        reason=payload.reason,
        client_ip=_get_client_ip(request),
    )


@router.get(
    "/audit-logs",
    response_model=AdminAuditLogListResponse,
    summary="List immutable platform administrator audit logs",
)
def admin_audit_logs(
    search: str | None = Query(default=None, max_length=120),
    action_filter: str | None = Query(default=None, alias="action"),
    admin_email: str | None = Query(default=None, max_length=255),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminAuditLogListResponse:
    return list_admin_audit_logs(
        db=db,
        search=search,
        action_filter=action_filter,
        admin_email=admin_email,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/system-health",
    response_model=AdminSystemHealthResponse,
    summary="System health, AI status, storage status, and runtime error metrics",
)
def admin_system_health(
    _: AdminSessionContext = Depends(get_current_admin_context),
    db: Session = Depends(get_db),
) -> AdminSystemHealthResponse:
    return get_admin_system_health(db)
