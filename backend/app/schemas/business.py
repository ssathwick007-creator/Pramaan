import re

from pydantic import BaseModel, Field, field_validator

GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")


class BusinessUpdateRequest(BaseModel):
    """Business onboarding / profile update payload with optional fields."""

    business_name: str | None = Field(default=None, min_length=2, max_length=200)
    business_type: str | None = Field(default=None, max_length=64)
    industry: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=500)
    gstin: str | None = Field(default=None, max_length=15)
    onboarding_completed: bool | None = None

    @field_validator("business_name")
    @classmethod
    def clean_business_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Business name must contain at least 2 characters.")
        return cleaned

    @field_validator("business_type", "industry", "address")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("gstin")
    @classmethod
    def clean_and_validate_gstin(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().upper()
        if not cleaned:
            return None
        if not GSTIN_RE.match(cleaned):
            raise ValueError("Enter a valid 15-character GSTIN (for example, 27AABCU9603R1ZM).")
        return cleaned
