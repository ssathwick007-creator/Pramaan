from dataclasses import dataclass
from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rate_limit import LoginRateLimiter, login_rate_limiter
from app.core.security import (
    ensure_utc,
    generate_csrf_token,
    generate_session_token,
    hash_password,
    hash_session_token,
    utc_now,
    verify_password,
)
from app.models import AdminAuditLog, Business, BusinessMembership, User, UserSession
from app.schemas.admin import AdminSessionResponse
from app.schemas.auth import (
    AuthSessionResponse,
    BusinessPublic,
    LoginRequest,
    RegisterRequest,
    UserPublic,
    validate_password_strength,
)
from app.schemas.business import BusinessUpdateRequest

# Precomputed Argon2id hash used to equalize timing when login email does not exist.
_DUMMY_ARGON2_HASH = hash_password("PramaanDummyPassword1!")


@dataclass(frozen=True)
class SessionContext:
    """Resolved authenticated user, active business, membership, and session."""

    user: User
    business: Business
    membership: BusinessMembership
    session: UserSession


@dataclass(frozen=True)
class AdminSessionContext:
    """Resolved authenticated Super Admin user and admin-scoped session."""

    user: User
    session: UserSession


def normalize_email(email: str) -> str:
    """Normalize email addresses consistently for uniqueness and lookups."""
    return email.strip().lower()


def build_user_public(user: User) -> UserPublic:
    """Map User ORM model to safe UserPublic projection."""
    return UserPublic(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        status=user.status,
        platform_role=user.platform_role,
        must_change_password=user.must_change_password,
        created_at=user.created_at,
    )


def build_auth_response(ctx: SessionContext) -> AuthSessionResponse:
    """Map an authenticated SessionContext to a safe API response."""
    return AuthSessionResponse(
        user=build_user_public(ctx.user),
        business=build_business_public(ctx.business),
        membership_role=ctx.membership.role,
        csrf_token=ctx.session.csrf_token,
    )


def build_admin_auth_response(ctx: AdminSessionContext) -> AdminSessionResponse:
    """Map an authenticated AdminSessionContext to a safe API response."""
    return AdminSessionResponse(
        user=build_user_public(ctx.user),
        platform_role=ctx.user.platform_role,
        must_change_password=ctx.user.must_change_password,
        csrf_token=ctx.session.csrf_token,
    )


def build_business_public(business: Business) -> BusinessPublic:
    """Map Business ORM model to BusinessPublic schema."""
    return BusinessPublic(
        id=business.id,
        business_name=business.business_name,
        business_type=business.business_type,
        industry=business.industry,
        address=business.address,
        gstin=business.gstin,
        onboarding_completed=business.onboarding_completed,
        status=business.status,
        created_at=business.created_at,
    )


def _create_user_session(
    db: Session,
    user: User,
    business: Business | None,
    remember_me: bool,
    session_scope: str = "business",
) -> tuple[UserSession, str]:
    settings = get_settings()
    raw_token = generate_session_token()
    csrf_token = generate_csrf_token()
    ttl = (
        timedelta(days=settings.remember_me_ttl_days)
        if remember_me
        else timedelta(hours=settings.session_ttl_hours)
    )
    session = UserSession(
        user_id=user.id,
        business_id=business.id if business is not None else None,
        session_scope=session_scope,
        token_hash=hash_session_token(raw_token),
        csrf_token=csrf_token,
        remember_me=remember_me,
        expires_at=utc_now() + ttl,
    )
    db.add(session)
    return session, raw_token


def register_account(db: Session, payload: RegisterRequest) -> tuple[SessionContext, str]:
    """Atomically create User, Business, owner BusinessMembership, and UserSession."""
    normalized_email = normalize_email(str(payload.email))
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    try:
        user = User(
            full_name=payload.full_name,
            email=normalized_email,
            password_hash=hash_password(payload.password),
            status="active",
            platform_role="user",
            must_change_password=False,
        )
        business = Business(
            business_name=payload.business_name,
            onboarding_completed=False,
            status="active",
        )
        db.add(user)
        db.add(business)
        db.flush()

        membership = BusinessMembership(
            user_id=user.id,
            business_id=business.id,
            role="owner",
        )
        db.add(membership)

        session, raw_token = _create_user_session(db, user, business, remember_me=False)
        db.commit()
        db.refresh(user)
        db.refresh(business)
        db.refresh(membership)
        db.refresh(session)
        return SessionContext(user=user, business=business, membership=membership, session=session), raw_token
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        ) from exc
    except Exception:
        db.rollback()
        raise


def authenticate_account(
    db: Session,
    payload: LoginRequest,
    client_ip: str,
    limiter: LoginRateLimiter = login_rate_limiter,
) -> tuple[SessionContext, str]:
    """Verify credentials with Argon2id, enforce account status & rate limits, and create session."""
    normalized_email = normalize_email(str(payload.email))
    allowed, retry_after = limiter.check_allowed(client_ip, normalized_email)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed sign-in attempts. Please wait and try again.",
            headers={"Retry-After": str(retry_after)},
        )

    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        verify_password(payload.password, _DUMMY_ARGON2_HASH)
        limiter.record_failure(client_ip, normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not verify_password(payload.password, user.password_hash):
        limiter.record_failure(client_ip, normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is not active.",
        )

    membership = db.scalar(
        select(BusinessMembership)
        .where(BusinessMembership.user_id == user.id)
        .order_by(BusinessMembership.created_at.asc())
    )
    if membership is None:
        if user.platform_role == "super_admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Platform administrator accounts must sign in via the Admin Portal.",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No business membership is associated with this account.",
        )

    business = db.get(Business, membership.business_id)
    if business is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Associated business record was not found.",
        )
    if business.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This business workspace has been suspended.",
        )

    session, raw_token = _create_user_session(db, user, business, remember_me=payload.remember_me)
    db.commit()
    db.refresh(session)
    limiter.reset_account(client_ip, normalized_email)

    return SessionContext(user=user, business=business, membership=membership, session=session), raw_token


def resolve_session_context(db: Session, raw_token: str | None) -> SessionContext | None:
    """Resolve an active, unrevoked, unexpired SessionContext from a cookie token."""
    if not raw_token:
        return None

    token_hash = hash_session_token(raw_token)
    session = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash))
    if session is None or session.revoked_at is not None:
        return None

    if session.session_scope != "business" or not session.business_id:
        return None

    if ensure_utc(session.expires_at) <= utc_now():
        return None

    user = db.get(User, session.user_id)
    business = db.get(Business, session.business_id)
    if user is None or business is None or user.status != "active" or business.status != "active":
        return None

    membership = db.scalar(
        select(BusinessMembership).where(
            BusinessMembership.user_id == user.id,
            BusinessMembership.business_id == business.id,
        )
    )
    if membership is None:
        return None

    return SessionContext(user=user, business=business, membership=membership, session=session)


def revoke_session(db: Session, session: UserSession) -> None:
    """Invalidate the active session immediately."""
    if session.revoked_at is None:
        session.revoked_at = utc_now()
        db.commit()


def update_business_profile(
    db: Session,
    ctx: SessionContext,
    payload: BusinessUpdateRequest,
) -> Business:
    """Update business onboarding/profile fields strictly for the authenticated session's business."""
    if ctx.membership.role not in {"owner", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only business owners or admins can update business details.",
        )

    business = ctx.business
    provided_fields = payload.model_fields_set

    if "business_name" in provided_fields and payload.business_name is not None:
        business.business_name = payload.business_name
    if "business_type" in provided_fields:
        business.business_type = payload.business_type
    if "industry" in provided_fields:
        business.industry = payload.industry
    if "address" in provided_fields:
        business.address = payload.address
    if "gstin" in provided_fields:
        business.gstin = payload.gstin
    if "onboarding_completed" in provided_fields and payload.onboarding_completed is not None:
        business.onboarding_completed = payload.onboarding_completed

    db.commit()
    db.refresh(business)
    return business


def authenticate_admin(
    db: Session,
    email: str,
    password: str,
    remember_me: bool,
    client_ip: str,
    limiter: LoginRateLimiter = login_rate_limiter,
) -> tuple[AdminSessionContext, str]:
    """Authenticate a Super Admin user strictly into an admin-scoped session."""
    normalized_email = normalize_email(email)
    rate_key = f"admin:{normalized_email}"
    allowed, retry_after = limiter.check_allowed(client_ip, rate_key)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed administrator sign-in attempts. Please wait and try again.",
            headers={"Retry-After": str(retry_after)},
        )

    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        verify_password(password, _DUMMY_ARGON2_HASH)
        limiter.record_failure(client_ip, rate_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator email or password.",
        )

    if not verify_password(password, user.password_hash):
        limiter.record_failure(client_ip, rate_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrator email or password.",
        )

    if user.platform_role != "super_admin":
        limiter.record_failure(client_ip, rate_key)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account does not have platform administrator privileges.",
        )

    if user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This administrator account is suspended.",
        )

    session, raw_token = _create_user_session(
        db,
        user=user,
        business=None,
        remember_me=remember_me,
        session_scope="admin",
    )
    db.add(
        AdminAuditLog(
            admin_user_id=user.id,
            admin_email_snapshot=user.email,
            action="admin_login",
            target_type="session",
            target_id=user.id,
            summary="Super Admin signed in to Platform Operations Console.",
            details_json={"must_change_password": user.must_change_password},
            ip_address=client_ip,
        )
    )
    db.commit()
    db.refresh(session)
    limiter.reset_account(client_ip, rate_key)
    return AdminSessionContext(user=user, session=session), raw_token


def resolve_admin_session_context(db: Session, raw_token: str | None) -> AdminSessionContext | None:
    """Resolve an active, unrevoked, unexpired Super Admin session context."""
    if not raw_token:
        return None

    token_hash = hash_session_token(raw_token)
    session = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash))
    if session is None or session.revoked_at is not None:
        return None

    if session.session_scope != "admin" or session.business_id is not None:
        return None

    if ensure_utc(session.expires_at) <= utc_now():
        return None

    user = db.get(User, session.user_id)
    if user is None or user.status != "active" or user.platform_role != "super_admin":
        return None

    return AdminSessionContext(user=user, session=session)


def change_admin_password(
    db: Session,
    ctx: AdminSessionContext,
    current_password: str,
    new_password: str,
    client_ip: str,
) -> AdminSessionContext:
    """Rotate Super Admin password, clear reset flag, and log the change."""
    if not verify_password(current_password, ctx.user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    validate_password_strength(new_password)
    if new_password == current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )

    ctx.user.password_hash = hash_password(new_password)
    ctx.user.must_change_password = False

    # Revoke any other active sessions for this admin user
    now = utc_now()
    other_sessions = db.scalars(
        select(UserSession).where(
            UserSession.user_id == ctx.user.id,
            UserSession.id != ctx.session.id,
            UserSession.revoked_at.is_(None),
        )
    ).all()
    for sess in other_sessions:
        sess.revoked_at = now

    db.add(
        AdminAuditLog(
            admin_user_id=ctx.user.id,
            admin_email_snapshot=ctx.user.email,
            action="admin_password_changed",
            target_type="user",
            target_id=ctx.user.id,
            summary="Super Admin updated account password.",
            details_json={"other_sessions_revoked": len(other_sessions)},
            ip_address=client_ip,
        )
    )
    db.commit()
    db.refresh(ctx.user)
    return AdminSessionContext(user=ctx.user, session=ctx.session)


def bootstrap_admin_account(
    db: Session,
    email: str,
    password: str,
    full_name: str = "Platform Administrator",
    require_reset: bool = True,
) -> tuple[User, bool]:
    """Securely provision an initial Super Admin account without hardcoded credentials."""
    normalized_email = normalize_email(email)
    validate_password_strength(password)
    cleaned_name = " ".join(full_name.strip().split()) or "Platform Administrator"

    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        if existing.platform_role != "super_admin":
            raise ValueError(
                f"Account '{normalized_email}' exists as a business user and will not be elevated automatically."
            )
        return existing, False

    admin_user = User(
        full_name=cleaned_name,
        email=normalized_email,
        password_hash=hash_password(password),
        status="active",
        platform_role="super_admin",
        must_change_password=require_reset,
    )
    db.add(admin_user)
    db.flush()
    db.add(
        AdminAuditLog(
            admin_user_id=admin_user.id,
            admin_email_snapshot=admin_user.email,
            action="admin_bootstrapped",
            target_type="user",
            target_id=admin_user.id,
            summary="Initial Super Admin account provisioned.",
            details_json={"require_password_change": require_reset},
            ip_address="bootstrap",
        )
    )
    db.commit()
    db.refresh(admin_user)
    return admin_user, True
