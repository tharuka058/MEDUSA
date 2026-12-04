"""Persist report options and case-scoped recovery plans."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0007_reporting_recovery"
down_revision = "0006_attack_chain"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("reports", sa.Column("draft_options", postgresql.JSONB(), nullable=False,
                                     server_default=sa.text("'{}'::jsonb")))
    op.add_column("reports", sa.Column("reviewed_digest", sa.CHAR(64), nullable=True))
    op.add_column("cases", sa.Column("recovery_plan", postgresql.JSONB(), nullable=False,
                                    server_default=sa.text("'{}'::jsonb")))


def downgrade():
    op.drop_column("cases", "recovery_plan")
    op.drop_column("reports", "reviewed_digest")
    op.drop_column("reports", "draft_options")
