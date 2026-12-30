"""payment_followups

Revision ID: f19a3c4d8e20
Revises: c89e4b12a901
Create Date: 2026-12-29 22:45:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f19a3c4d8e20"
down_revision: Union[str, Sequence[str], None] = "c89e4b12a901"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "payment_followups",
        sa.Column("transaction_id", sa.String(length=36), nullable=False),
        sa.Column("business_id", sa.String(length=36), nullable=False),
        sa.Column("created_by_user_id", sa.String(length=36), nullable=True),
        sa.Column("created_by_name_snapshot", sa.String(length=120), nullable=False),
        sa.Column("contact_person", sa.String(length=120), nullable=True),
        sa.Column("channel", sa.String(length=24), nullable=False),
        sa.Column("subject", sa.String(length=200), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("followup_date", sa.Date(), nullable=False),
        sa.Column("next_reminder_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["business_id"], ["businesses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["transaction_id"], ["transactions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("payment_followups", schema=None) as batch_op:
        batch_op.create_index(
            "ix_payment_followups_biz_status_reminder",
            ["business_id", "status", "next_reminder_date"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_followups_business_id"),
            ["business_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_followups_followup_date"),
            ["followup_date"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_followups_next_reminder_date"),
            ["next_reminder_date"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_followups_status"),
            ["status"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_payment_followups_transaction_id"),
            ["transaction_id"],
            unique=False,
        )
        batch_op.create_index(
            "ix_payment_followups_txn_created",
            ["transaction_id", "created_at"],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("payment_followups", schema=None) as batch_op:
        batch_op.drop_index("ix_payment_followups_txn_created")
        batch_op.drop_index(batch_op.f("ix_payment_followups_transaction_id"))
        batch_op.drop_index(batch_op.f("ix_payment_followups_status"))
        batch_op.drop_index(batch_op.f("ix_payment_followups_next_reminder_date"))
        batch_op.drop_index(batch_op.f("ix_payment_followups_followup_date"))
        batch_op.drop_index(batch_op.f("ix_payment_followups_business_id"))
        batch_op.drop_index("ix_payment_followups_biz_status_reminder")
    op.drop_table("payment_followups")
