from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import constant_time_equals
from app.db.session import get_db
from app.services.auth_service import (
    AdminSessionContext,
    SessionContext,
    resolve_admin_session_context,
    resolve_session_context,
)


def _validate_csrf_token(
    request: Request,
    expected_csrf_token: str,
    x_csrf_token: str | None,
    *,
    csrf_cookie_name: str | None = None,
) -> None:
    settings = get_settings()
    if not constant_time_equals(x_csrf_token, expected_csrf_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing CSRF token.",
        )

    cookie_name = csrf_cookie_name or settings.csrf_cookie_name
    csrf_cookie = request.cookies.get(cookie_name)
    if csrf_cookie is not None and not constant_time_equals(csrf_cookie, x_csrf_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF cookie mismatch.",
        )


def get_current_session_context(
    request: Request,
    db: Session = Depends(get_db),
) -> SessionContext:
    """Require a valid, active HttpOnly business session cookie."""
    settings = get_settings()
    raw_token = request.cookies.get(settings.session_cookie_name)
    ctx = resolve_session_context(db, raw_token)
    if ctx is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return ctx


def require_csrf(
    request: Request,
    ctx: SessionContext = Depends(get_current_session_context),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> SessionContext:
    """Enforce CSRF token validation for authenticated state-changing requests."""
    settings = get_settings()
    _validate_csrf_token(
        request,
        ctx.session.csrf_token,
        x_csrf_token,
        csrf_cookie_name=settings.csrf_cookie_name,
    )
    return ctx


def get_current_admin_session_allow_reset(
    request: Request,
    db: Session = Depends(get_db),
) -> AdminSessionContext:
    """Require a valid, active Super Admin session (permits password rotation flow)."""
    settings = get_settings()
    raw_admin_token = request.cookies.get(settings.admin_session_cookie_name)
    admin_ctx = resolve_admin_session_context(db, raw_admin_token)
    if admin_ctx is not None:
        return admin_ctx

    # Differentiate authenticated ordinary business user vs unauthenticated request
    raw_business_token = request.cookies.get(settings.session_cookie_name)
    business_ctx = resolve_session_context(db, raw_business_token)
    if business_ctx is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform administrator privileges required.",
        )
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Administrator authentication required.",
    )


def get_current_admin_context(
    ctx: AdminSessionContext = Depends(get_current_admin_session_allow_reset),
) -> AdminSessionContext:
    """Require an active Super Admin session whose initial password change is complete."""
    if ctx.user.must_change_password:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password change required before accessing administrator controls.",
        )
    return ctx


def require_admin_csrf_allow_reset(
    request: Request,
    ctx: AdminSessionContext = Depends(get_current_admin_session_allow_reset),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> AdminSessionContext:
    """Enforce CSRF validation for admin auth mutations (logout, password change)."""
    settings = get_settings()
    _validate_csrf_token(
        request,
        ctx.session.csrf_token,
        x_csrf_token,
        csrf_cookie_name=settings.admin_csrf_cookie_name,
    )
    return ctx


def require_admin_csrf(
    request: Request,
    ctx: AdminSessionContext = Depends(get_current_admin_context),
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> AdminSessionContext:
    """Enforce CSRF validation for Super Admin state-changing operations."""
    settings = get_settings()
    _validate_csrf_token(
        request,
        ctx.session.csrf_token,
        x_csrf_token,
        csrf_cookie_name=settings.admin_csrf_cookie_name,
    )
    return ctx


__all__ = [
    "get_db",
    "get_current_session_context",
    "require_csrf",
    "get_current_admin_session_allow_reset",
    "get_current_admin_context",
    "require_admin_csrf_allow_reset",
    "require_admin_csrf",
]
