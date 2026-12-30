from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    Index,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Transaction(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """MSME supplier payment claim case linked to a Purchase Order and Invoice."""

    __tablename__ = "transactions"
    __table_args__ = (
        UniqueConstraint("business_id", "transaction_code", name="uq_transactions_business_code"),
        UniqueConstraint("business_id", "invoice_number", name="uq_transactions_business_invoice"),
        Index("ix_transactions_business_status_created", "business_id", "status", "created_at"),
    )

    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    transaction_code: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)

    buyer_name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    buyer_gstin: Mapped[str | None] = mapped_column(String(15), nullable=True, index=True)
    buyer_contact: Mapped[str | None] = mapped_column(String(255), nullable=True)

    po_number: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    po_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    invoice_number: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    claimed_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2, asdecimal=True),
        nullable=False,
    )
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    payment_due_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    payment_terms: Mapped[str | None] = mapped_column(String(120), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[str] = mapped_column(String(24), nullable=False, default="draft", index=True)

    created_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    updated_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    business = relationship("Business", back_populates="transactions")
    created_by = relationship("User", foreign_keys=[created_by_user_id])
    updated_by = relationship("User", foreign_keys=[updated_by_user_id])
    activities = relationship(
        "TransactionActivity",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="TransactionActivity.created_at.desc()",
    )
    documents = relationship(
        "Document",
        back_populates="transaction",
        cascade="all, delete-orphan",
    )
    verification_runs = relationship(
        "VerificationRun",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="VerificationRun.created_at.desc()",
    )
    agent_conversations = relationship(
        "AgentConversation",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="AgentConversation.updated_at.desc()",
    )
    readiness_assessments = relationship(
        "ReadinessAssessment",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="ReadinessAssessment.created_at.desc()",
    )
    followups = relationship(
        "PaymentFollowUp",
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="PaymentFollowUp.created_at.desc()",
    )


class TransactionActivity(UUIDPrimaryKeyMixin, Base):
    """Audit trail event for a payment claim transaction."""

    __tablename__ = "transaction_activity"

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
    actor_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    actor_name_snapshot: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    summary: Mapped[str] = mapped_column(String(400), nullable=False)
    changes_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )

    transaction = relationship("Transaction", back_populates="activities")
