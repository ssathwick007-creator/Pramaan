from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class VerificationRun(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Deterministic cross-document verification execution for a transaction."""

    __tablename__ = "verification_runs"
    __table_args__ = (
        Index("ix_verification_runs_biz_txn_created", "business_id", "transaction_id", "created_at"),
        Index("ix_verification_runs_biz_status", "business_id", "overall_status"),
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
    triggered_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    overall_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="incomplete",
        index=True,
    )
    total_rules_checked: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    passed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    warning_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    failed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    missing_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    uncertain_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    input_snapshot_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    transaction = relationship("Transaction", back_populates="verification_runs")
    triggered_by = relationship("User", foreign_keys=[triggered_by_user_id])
    findings = relationship(
        "VerificationFinding",
        back_populates="verification_run",
        cascade="all, delete-orphan",
        order_by="VerificationFinding.display_order.asc()",
    )
    line_comparisons = relationship(
        "VerificationLineComparison",
        back_populates="verification_run",
        cascade="all, delete-orphan",
        order_by="VerificationLineComparison.display_order.asc()",
    )


class VerificationFinding(UUIDPrimaryKeyMixin, Base):
    """Individual rule finding with source citations, expected/actual values, and action."""

    __tablename__ = "verification_findings"
    __table_args__ = (
        Index("ix_verification_findings_run_status", "verification_run_id", "status"),
    )

    verification_run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("verification_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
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
    rule_code: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    finding_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)

    expected_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    actual_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    variance_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)

    affected_documents_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    verification_run = relationship("VerificationRun", back_populates="findings")


class VerificationLineComparison(UUIDPrimaryKeyMixin, Base):
    """3-way line-item comparison snapshot across PO, Tax Invoice, Delivery Challans, and GRN."""

    __tablename__ = "verification_line_comparisons"

    verification_run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("verification_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_key: Mapped[str] = mapped_column(String(120), nullable=False)
    product_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    po_qty: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    po_unit_price: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    po_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)

    invoiced_qty: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    invoiced_unit_price: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    invoiced_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)

    cumulative_delivered_qty: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    grn_received_qty: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)

    match_status: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_refs_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    verification_run = relationship("VerificationRun", back_populates="line_comparisons")
