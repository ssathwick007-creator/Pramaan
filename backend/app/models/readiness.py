from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UUIDPrimaryKeyMixin


class ReadinessAssessment(UUIDPrimaryKeyMixin, Base):
    """Immutable deterministic evidence readiness checkpoint for audit history."""

    __tablename__ = "readiness_assessments"
    __table_args__ = (
        Index("ix_readiness_biz_txn_created", "business_id", "transaction_id", "created_at"),
        Index("ix_readiness_biz_status", "business_id", "readiness_status"),
    )

    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    transaction_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    assessed_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    assessed_by_name_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    verification_run_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("verification_runs.id", ondelete="SET NULL"),
        nullable=True,
    )

    readiness_status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    verification_is_stale: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    verification_overall_status: Mapped[str | None] = mapped_column(String(32), nullable=True)

    documents_present_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    missing_evidence_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    discrepancy_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    uncertain_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    action_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    headline: Mapped[str] = mapped_column(String(240), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    snapshot_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )

    transaction = relationship("Transaction", back_populates="readiness_assessments")
    assessed_by = relationship("User", foreign_keys=[assessed_by_user_id])
