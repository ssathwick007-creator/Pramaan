from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class DocumentExtractionRun(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Version-scoped AI extraction execution record for an uploaded document."""

    __tablename__ = "document_extraction_runs"
    __table_args__ = (
        Index("ix_extraction_runs_doc_ver", "business_id", "document_id", "version_number"),
        Index("ix_extraction_runs_status", "business_id", "processing_status", "review_status"),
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
    document_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_version_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("document_versions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    document_category: Mapped[str] = mapped_column(String(40), nullable=False)

    processing_status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending",
        index=True,
    )
    review_status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending_review",
        index=True,
    )
    extraction_method: Mapped[str | None] = mapped_column(String(32), nullable=True)
    ai_provider: Mapped[str] = mapped_column(String(32), nullable=False, default="gemini")
    ai_model: Mapped[str] = mapped_column(String(80), nullable=False)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)

    raw_extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    page_texts_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    ai_raw_response_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    missing_fields_json: Mapped[list | None] = mapped_column(JSON, nullable=True)
    overall_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    triggered_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    document = relationship("Document", back_populates="extraction_runs")
    triggered_by = relationship("User", foreign_keys=[triggered_by_user_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_user_id])
    fields = relationship(
        "ExtractedField",
        back_populates="extraction_run",
        cascade="all, delete-orphan",
        order_by="ExtractedField.display_order.asc()",
    )
    line_items = relationship(
        "ExtractedLineItem",
        back_populates="extraction_run",
        cascade="all, delete-orphan",
        order_by="ExtractedLineItem.line_number.asc()",
    )
    review_events = relationship(
        "ExtractionReviewEvent",
        back_populates="extraction_run",
        cascade="all, delete-orphan",
        order_by="ExtractionReviewEvent.created_at.desc()",
    )


class ExtractedField(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Structured header/party/monetary field extracted from a document with human correction state."""

    __tablename__ = "extracted_fields"
    __table_args__ = (
        UniqueConstraint("extraction_run_id", "field_key", name="uq_extraction_run_field_key"),
    )

    extraction_run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("document_extraction_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    field_group: Mapped[str] = mapped_column(String(40), nullable=False)
    field_key: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    field_label: Mapped[str] = mapped_column(String(120), nullable=False)
    value_type: Mapped[str] = mapped_column(String(24), nullable=False, default="string")

    extracted_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    corrected_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_snippet: Mapped[str | None] = mapped_column(String(300), nullable=True)

    review_status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending",
        index=True,
    )
    reviewed_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    extraction_run = relationship("DocumentExtractionRun", back_populates="fields")


class ExtractedLineItem(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Structured line item extracted from a Purchase Order, Tax Invoice, Challan, or GRN."""

    __tablename__ = "extracted_line_items"

    extraction_run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("document_extraction_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    business_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("businesses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    product_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    taxable_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    gst_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    gst_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    delivered_quantity: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)
    received_quantity: Mapped[Decimal | None] = mapped_column(Numeric(16, 4), nullable=True)

    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_snippet: Mapped[str | None] = mapped_column(String(300), nullable=True)
    original_payload_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    review_status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pending",
        index=True,
    )
    reviewed_by_user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    extraction_run = relationship("DocumentExtractionRun", back_populates="line_items")


class ExtractionReviewEvent(UUIDPrimaryKeyMixin, Base):
    """Audit trail for extraction execution and human review actions."""

    __tablename__ = "extraction_review_events"

    extraction_run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("document_extraction_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("documents.id", ondelete="CASCADE"),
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
    metadata_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )

    extraction_run = relationship("DocumentExtractionRun", back_populates="review_events")
