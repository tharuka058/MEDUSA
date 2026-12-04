"""Store owner-scoped prevention progress and manually tracked exposure references."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0009_prevention"
down_revision = "0008_advanced_detection"


def upgrade():
    for table, field in (
        ("user_preferences", "privacy_audit"), ("user_preferences", "academy_progress"),
        ("cases", "exposure_records"),
    ):
        op.add_column(table, sa.Column(field, JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")))


def downgrade():
    op.drop_column("cases", "exposure_records")
    op.drop_column("user_preferences", "academy_progress")
    op.drop_column("user_preferences", "privacy_audit")
