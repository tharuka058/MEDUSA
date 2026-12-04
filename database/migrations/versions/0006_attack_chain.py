"""Persist scoped incident observations and reviewable attack-chain snapshots."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006_attack_chain"
down_revision = "0005_analysis_review"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("cases", sa.Column("chain_snapshot", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")))
    for table, owner in (("digital_entities", "owner_user_id"), ("ai_analysis_runs", "owner_user_id")):
        op.add_column(table, sa.Column("incident_id", postgresql.UUID(), nullable=True))
        op.create_foreign_key(f"fk_{table}_incident_scope", table, "incidents",
                              ["incident_id", "case_id", owner], ["id", "case_id", "owner_user_id"], ondelete="CASCADE")
        op.create_index(f"idx_{table}_incident", table, ["incident_id"])
    op.create_unique_constraint("uq_digital_entities_observation", "digital_entities", ["incident_id", "identifier_hash"])
    op.add_column("incident_relationships", sa.Column("supporting_records", postgresql.JSONB(), nullable=False,
                                                     server_default=sa.text("'{}'::jsonb")))
    for name, type_ in (
        ("dedupe_key", sa.String(80)), ("rule_version", sa.String(48)), ("workflow_version", sa.String(48)),
        ("reviewed_at", sa.DateTime(timezone=True)), ("removed_at", sa.DateTime(timezone=True)),
    ):
        op.add_column("incident_relationships", sa.Column(name, type_, nullable=True))
    op.create_unique_constraint("uq_relationships_case_pair", "incident_relationships", ["case_id", "dedupe_key"])


def downgrade():
    op.drop_constraint("uq_relationships_case_pair", "incident_relationships", type_="unique")
    for name in ("removed_at", "reviewed_at", "workflow_version", "rule_version", "dedupe_key", "supporting_records"):
        op.drop_column("incident_relationships", name)
    op.drop_constraint("uq_digital_entities_observation", "digital_entities", type_="unique")
    for table in ("ai_analysis_runs", "digital_entities"):
        op.drop_index(f"idx_{table}_incident", table_name=table)
        op.drop_constraint(f"fk_{table}_incident_scope", table, type_="foreignkey")
        op.drop_column(table, "incident_id")
    op.drop_column("cases", "chain_snapshot")
