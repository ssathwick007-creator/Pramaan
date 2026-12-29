"""admin_analytics_indexes

Revision ID: c89e4b12a901
Revises: 2621a3760b61
Create Date: 2026-12-28 17:45:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = "c89e4b12a901"
down_revision: Union[str, Sequence[str], None] = "2621a3760b61"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for table in (
        "users",
        "businesses",
        "transactions",
        "documents",
        "document_extraction_runs",
        "verification_runs",
    ):
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.create_index(f"ix_{table}_created_at", ["created_at"], unique=False)


def downgrade() -> None:
    for table in (
        "verification_runs",
        "document_extraction_runs",
        "documents",
        "transactions",
        "businesses",
        "users",
    ):
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.drop_index(f"ix_{table}_created_at")
