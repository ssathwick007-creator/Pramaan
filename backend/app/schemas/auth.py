from datetime import datetime
import re

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

PASSWORD_UPPER_RE = re.compile(r"[A-Z]")
PASSWORD_LOWER_RE = re.compile(r"[a-z]")
PASSWORD_DIGIT_RE = re.compile(r"\d")


def validate_password_strength(password: str) -> str:
    """Enforce baseline password complexity for new accounts."""
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(password) > 128:
        raise ValueError("Password must not exceed 128 characters.")
    if not PASSWORD_UPPER_RE.search(password):
        raise ValueError("Password must include at least one uppercase letter.")
    if not PASSWORD_LOWER_RE.search(password):
        raise ValueError("Password must include at least one lowercase letter.")
    if not PASSWORD_DIGIT_RE.search(password):
        raise ValueError("Password must include at least one number.")
    return password


class RegisterRequest(BaseModel):
    """Registration payload creating user, business, and owner membership."""

    full_name: str = Field(min_length=2, max_length=120)
    business_name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    accept_terms: bool

    @field_validator("full_name", "business_name")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Must contain at least 2 non-whitespace characters.")
        return cleaned

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, value: str) -> str:
        return validate_password_strength(value)

    @model_validator(mode="after")
    def validate_cross_fields(self) -> "RegisterRequest":
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match.")
        if not self.accept_terms:
            raise ValueError("You must accept the terms of service to create an account.")
        return self


class LoginRequest(BaseModel):
    """Login credentials payload."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class UserPublic(BaseModel):
    """Public user projection (never exposes password hashes)."""

    id: str
    full_name: str
    email: str
    status: str
    platform_role: str = "user"
    must_change_password: bool = False
    created_at: datetime


class BusinessPublic(BaseModel):
    """Public business projection."""

    id: str
    business_name: str
    business_type: str | None
    industry: str | None
    address: str | None
    gstin: str | None
    onboarding_completed: bool
    status: str = "active"
    created_at: datetime


class AuthSessionResponse(BaseModel):
    """Authenticated user, active business, and CSRF token."""

    user: UserPublic
    business: BusinessPublic
    membership_role: str
    csrf_token: str


class LogoutResponse(BaseModel):
    """Logout confirmation response."""

    message: str
