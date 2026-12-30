from datetime import date, datetime, timezone

from sqlalchemy import Date, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class PaymentFollowUp(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Supplier-recorded payment follow-up activity and reminder for a transaction."""

    __tablename__ = "payment_followups"
    __table_args__ = (
        Index(
            "ix_payment_followups_biz_status_reminder",
            "business_id",
            "status",
            "next_reminder_date",
        ),
        Index(
            "ix_payment_followups_txn_created",
            "transaction_id",
            "created_at",
        ),
    )

    transaction_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("transactions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_by_name_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)

    contact_person: Mapped[str | None] = mapped_column(String(120), nullable=True)
    channel: Mapped[str] = mapped_column(String(24), nullable=False, default="email")
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    followup_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    next_reminder_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending", index=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    transaction = relationship("Transaction", back_populates="followups")
