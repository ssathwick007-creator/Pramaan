from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Business(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """MSME supplier business entity."""

    __tablename__ = "businesses"

    business_name: Mapped[str] = mapped_column(String(200), nullable=False)
    business_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    industry: Mapped[str | None] = mapped_column(String(120), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(15), nullable=True, index=True)
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="active", index=True)

    memberships = relationship(
        "BusinessMembership",
        back_populates="business",
        cascade="all, delete-orphan",
    )
    sessions = relationship(
        "UserSession",
        back_populates="business",
        cascade="all, delete-orphan",
    )
    transactions = relationship(
        "Transaction",
        back_populates="business",
        cascade="all, delete-orphan",
    )
