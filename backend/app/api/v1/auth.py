from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.core.config import get_settings
from app.schemas.auth import (
    AuthSessionResponse,
    LoginRequest,
    LogoutResponse,
    RegisterRequest,
)
from app.services.auth_service import (
    SessionContext,
    authenticate_account,
    build_auth_response,
    register_account,
    revoke_session,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _get_client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _set_cookie_pair(
    response: Response,
    *,
    session_cookie_name: str,
    csrf_cookie_name: str,
    raw_session_token: str,
    csrf_token: str,
    remember_me: bool,
) -> None:
    settings = get_settings()
    max_age = (
        settings.remember_me_ttl_days * 86400
        if remember_me
        else settings.session_ttl_hours * 3600
    )
    response.set_cookie(
        key=session_cookie_name,
        value=raw_session_token,
        max_age=max_age,
        httponly=True,
        samesite="lax",
        secure=settings.effective_cookie_secure,
        path="/",
    )
    response.set_cookie(
        key=csrf_cookie_name,
        value=csrf_token,
        max_age=max_age,
        httponly=False,
        samesite="lax",
        secure=settings.effective_cookie_secure,
        path="/",
    )


def _clear_cookie_pair(
    response: Response,
    *,
    session_cookie_name: str,
    csrf_cookie_name: str,
) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=session_cookie_name,
        httponly=True,
        samesite="lax",
        secure=settings.effective_cookie_secure,
        path="/",
    )
    response.delete_cookie(
        key=csrf_cookie_name,
        httponly=False,
        samesite="lax",
        secure=settings.effective_cookie_secure,
        path="/",
    )


def _set_auth_cookies(
    response: Response,
    raw_session_token: str,
    csrf_token: str,
    remember_me: bool,
) -> None:
    settings = get_settings()
    _set_cookie_pair(
        response,
        session_cookie_name=settings.session_cookie_name,
        csrf_cookie_name=settings.csrf_cookie_name,
        raw_session_token=raw_session_token,
        csrf_token=csrf_token,
        remember_me=remember_me,
    )


def _clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    _clear_cookie_pair(
        response,
        session_cookie_name=settings.session_cookie_name,
        csrf_cookie_name=settings.csrf_cookie_name,
    )


def _set_admin_auth_cookies(
    response: Response,
    raw_session_token: str,
    csrf_token: str,
    remember_me: bool,
) -> None:
    settings = get_settings()
    _set_cookie_pair(
        response,
        session_cookie_name=settings.admin_session_cookie_name,
        csrf_cookie_name=settings.admin_csrf_cookie_name,
        raw_session_token=raw_session_token,
        csrf_token=csrf_token,
        remember_me=remember_me,
    )


def _clear_admin_auth_cookies(response: Response) -> None:
    settings = get_settings()
    _clear_cookie_pair(
        response,
        session_cookie_name=settings.admin_session_cookie_name,
        csrf_cookie_name=settings.admin_csrf_cookie_name,
    )


@router.post(
    "/register",
    response_model=AuthSessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register user, business, and owner membership",
)
def register(
    payload: RegisterRequest,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthSessionResponse:
    ctx, raw_token = register_account(db, payload)
    _set_auth_cookies(response, raw_token, ctx.session.csrf_token, remember_me=False)
    return build_auth_response(ctx)


@router.post(
    "/login",
    response_model=AuthSessionResponse,
    summary="Authenticate user and start session",
)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthSessionResponse:
    ctx, raw_token = authenticate_account(db, payload, client_ip=_get_client_ip(request))
    _set_auth_cookies(
        response,
        raw_token,
        ctx.session.csrf_token,
        remember_me=payload.remember_me,
    )
    return build_auth_response(ctx)


@router.post(
    "/logout",
    response_model=LogoutResponse,
    summary="Revoke active session and clear cookies",
)
def logout(
    response: Response,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    revoke_session(db, ctx.session)
    _clear_auth_cookies(response)
    return LogoutResponse(message="Signed out successfully.")


@router.get(
    "/me",
    response_model=AuthSessionResponse,
    summary="Get authenticated user, active business, and membership role",
)
def get_me(ctx: SessionContext = Depends(get_current_session_context)) -> AuthSessionResponse:
    return build_auth_response(ctx)
