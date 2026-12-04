"""Initial MEDUSA PostgreSQL schema with all 17 normalized tables.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-04 20:25:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    op.execute("CREATE EXTENSION IF NOT EXISTS citext")

    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("email", postgresql.CITEXT(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", sa.String(length=20), server_default=sa.text("'survivor'"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("role IN ('survivor', 'admin')", name="ck_users_role_valid"),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )

    op.create_table(
        "user_profiles",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("display_alias", sa.String(length=80), nullable=False),
        sa.Column("avatar_initials", sa.String(length=4), server_default=sa.text("'ME'"), nullable=False),
        sa.Column("district_code", sa.String(length=32), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_user_profiles_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", name="pk_user_profiles"),
    )

    op.create_table(
        "auth_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("token_family_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("refresh_token_hash", sa.String(length=128), nullable=False),
        sa.Column("device_label", sa.String(length=120), nullable=True),
        sa.Column("ip_prefix", sa.String(length=45), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revocation_reason", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_auth_sessions_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_auth_sessions"),
        sa.UniqueConstraint("refresh_token_hash", name="uq_auth_sessions_refresh_token_hash"),
    )
    op.create_index(
        "idx_auth_sessions_user_active",
        "auth_sessions",
        ["user_id", "expires_at"],
        unique=False,
        postgresql_where=sa.text("revoked_at IS NULL"),
    )

    op.create_table(
        "user_preferences",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("language", sa.String(length=5), server_default=sa.text("'en'"), nullable=False),
        sa.Column("theme", sa.String(length=10), server_default=sa.text("'light'"), nullable=False),
        sa.Column("discreet_mode", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sensitive_notifications_enabled", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("quick_exit_url", sa.String(length=255), server_default=sa.text("'https://www.google.com'"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("language IN ('en', 'si', 'ta')", name="ck_user_preferences_language_valid"),
        sa.CheckConstraint("theme IN ('light', 'dark')", name="ck_user_preferences_theme_valid"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_user_preferences_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", name="pk_user_preferences"),
    )

    op.create_table(
        "cases",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("case_code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("status", sa.String(length=24), server_default=sa.text("'active'"), nullable=False),
        sa.Column("storage_mode", sa.String(length=24), server_default=sa.text("'device_only'"), nullable=False),
        sa.Column("safety_plan_progress", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("status IN ('active', 'archived', 'pending_deletion')", name="ck_cases_status_valid"),
        sa.CheckConstraint("storage_mode IN ('device_only', 'metadata_sync', 'ciphertext_sync')", name="ck_cases_storage_mode_valid"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_cases_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_cases"),
        sa.UniqueConstraint("case_code", name="uq_cases_case_code"),
    )
    op.create_index("idx_cases_owner_status", "cases", ["owner_user_id", "status", sa.text("updated_at DESC")], unique=False)

    op.create_table(
        "consent_receipts",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("scope", sa.String(length=48), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("provider_disclosed", sa.String(length=64), nullable=True),
        sa.Column("granted", sa.Boolean(), nullable=False),
        sa.Column("policy_version", sa.String(length=24), nullable=False),
        sa.Column("granted_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "scope IN ('local_storage', 'metadata_sync', 'ai_text_analysis', 'ai_image_screening', 'trusted_circle_share', 'emergency_sms_location')",
            name="ck_consent_receipts_scope_valid",
        ),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_consent_receipts_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_consent_receipts_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_consent_receipts"),
    )
    op.create_index("idx_consent_user_scope", "consent_receipts", ["user_id", "scope", "granted", "revoked_at"], unique=False)

    op.create_table(
        "incidents",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("incident_type", sa.String(length=48), nullable=False),
        sa.Column("platform", sa.String(length=64), nullable=True),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("user_notes_ciphertext", sa.Text(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("timestamp_source", sa.String(length=24), server_default=sa.text("'user_reported'"), nullable=False),
        sa.Column("review_status", sa.String(length=24), server_default=sa.text("'open'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("timestamp_source IN ('user_reported', 'device_clock', 'platform_ui')", name="ck_incidents_timestamp_source_valid"),
        sa.CheckConstraint("review_status IN ('open', 'reviewed', 'included_in_report')", name="ck_incidents_review_status_valid"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_incidents_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_incidents_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_incidents"),
    )
    op.create_index("idx_incidents_case_occurred", "incidents", ["case_id", sa.text("occurred_at DESC")], unique=False)

    op.create_table(
        "digital_entities",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("entity_type", sa.String(length=32), nullable=False),
        sa.Column("identifier_hash", sa.String(length=128), nullable=False),
        sa.Column("display_label", sa.String(length=180), nullable=False),
        sa.Column("platform", sa.String(length=64), nullable=True),
        sa.Column("source_type", sa.String(length=24), server_default=sa.text("'user_confirmed'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("entity_type IN ('handle', 'url', 'phone', 'email', 'account_id')", name="ck_digital_entities_entity_type_valid"),
        sa.CheckConstraint("source_type IN ('user_confirmed', 'ai_extracted')", name="ck_digital_entities_source_type_valid"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_digital_entities_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_digital_entities_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_digital_entities"),
    )

    op.create_table(
        "evidence_metadata",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evidence_code", sa.String(length=24), nullable=False),
        sa.Column("modality", sa.String(length=24), nullable=False),
        sa.Column("mime_type", sa.String(length=120), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("sha256_hash", sa.CHAR(length=64), nullable=False),
        sa.Column("encryption_alg", sa.String(length=32), server_default=sa.text("'AES-256-GCM'"), nullable=False),
        sa.Column("encryption_iv_b64", sa.String(length=64), nullable=False),
        sa.Column("local_vault_key_ref", sa.String(length=128), nullable=False),
        sa.Column("exif_stripped", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("redacted_copy_exists", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("modality IN ('image', 'message', 'audio', 'web_capture', 'document')", name="ck_evidence_metadata_modality_valid"),
        sa.CheckConstraint("byte_size > 0", name="ck_evidence_metadata_byte_size_positive"),
        sa.CheckConstraint("sha256_hash ~ '^[0-9a-fA-F]{64}$'", name="ck_evidence_metadata_sha256_hex_valid"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_evidence_metadata_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_evidence_metadata_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_evidence_metadata"),
        sa.UniqueConstraint("case_id", "evidence_code", name="uq_evidence_case_code"),
    )
    op.create_index("idx_evidence_case_hash", "evidence_metadata", ["case_id", "sha256_hash"], unique=False)

    op.create_table(
        "incident_evidence_links",
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evidence_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["evidence_id"], ["evidence_metadata.id"], name="fk_incident_evidence_links_evidence_id_evidence_metadata", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["incident_id"], ["incidents.id"], name="fk_incident_evidence_links_incident_id_incidents", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_incident_evidence_links_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("incident_id", "evidence_id", name="pk_incident_evidence_links"),
    )

    op.create_table(
        "ai_analysis_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("consent_receipt_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workflow_name", sa.String(length=64), nullable=False),
        sa.Column("input_language", sa.String(length=8), nullable=False),
        sa.Column("status", sa.String(length=20), server_default=sa.text("'queued'"), nullable=False),
        sa.Column("model_provider", sa.String(length=48), nullable=False),
        sa.Column("model_version", sa.String(length=64), nullable=False),
        sa.Column("findings_json", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("error_code", sa.String(length=64), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("input_language IN ('en', 'si', 'ta', 'mixed')", name="ck_ai_analysis_runs_input_language_valid"),
        sa.CheckConstraint("status IN ('queued', 'running', 'completed', 'failed', 'cancelled')", name="ck_ai_analysis_runs_status_valid"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_ai_analysis_runs_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["consent_receipt_id"], ["consent_receipts.id"], name="fk_ai_analysis_runs_consent_receipt_id_consent_receipts", ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_ai_analysis_runs_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_ai_analysis_runs"),
    )
    op.create_index("idx_ai_runs_case_status", "ai_analysis_runs", ["case_id", "status", sa.text("created_at DESC")], unique=False)

    op.create_table(
        "incident_relationships",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source_incident_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("target_incident_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("relationship_type", sa.String(length=48), nullable=False),
        sa.Column("provenance_source", sa.String(length=24), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("supporting_entity_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("confirmation_state", sa.String(length=24), server_default=sa.text("'suggested'"), nullable=False),
        sa.Column("ai_run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("provenance_source IN ('user_created', 'rule_engine', 'ai_suggested')", name="ck_incident_relationships_provenance_source_valid"),
        sa.CheckConstraint("confirmation_state IN ('suggested', 'confirmed', 'rejected')", name="ck_incident_relationships_confirmation_state_valid"),
        sa.CheckConstraint("source_incident_id <> target_incident_id", name="ck_incident_relationships_no_self_loop"),
        sa.ForeignKeyConstraint(["ai_run_id"], ["ai_analysis_runs.id"], name="fk_incident_relationships_ai_run_id_ai_analysis_runs", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_incident_relationships_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_incident_relationships_owner_user_id_users", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_incident_id"], ["incidents.id"], name="fk_incident_relationships_source_incident_id_incidents", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["supporting_entity_id"], ["digital_entities.id"], name="fk_incident_relationships_supporting_entity_id_digital_entities", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["target_incident_id"], ["incidents.id"], name="fk_incident_relationships_target_incident_id_incidents", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_incident_relationships"),
    )
    op.create_index("idx_relationships_case_state", "incident_relationships", ["case_id", "confirmation_state"], unique=False)

    op.create_table(
        "reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("case_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("destination_type", sa.String(length=48), nullable=False),
        sa.Column("status", sa.String(length=24), server_default=sa.text("'draft'"), nullable=False),
        sa.Column("selected_incident_ids", postgresql.ARRAY(postgresql.UUID(as_uuid=True)), server_default=sa.text("'{}'::uuid[]"), nullable=False),
        sa.Column("selected_evidence_ids", postgresql.ARRAY(postgresql.UUID(as_uuid=True)), server_default=sa.text("'{}'::uuid[]"), nullable=False),
        sa.Column("manifest_sha256", sa.CHAR(length=64), nullable=True),
        sa.Column("limitations_acknowledged", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("exported_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('draft', 'user_reviewed', 'exported')", name="ck_reports_status_valid"),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], name="fk_reports_case_id_cases", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_reports_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_reports"),
    )

    op.create_table(
        "trusted_contacts",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("alias", sa.String(length=80), nullable=False),
        sa.Column("contact_channel_ciphertext", sa.Text(), nullable=False),
        sa.Column("verification_status", sa.String(length=24), server_default=sa.text("'pending'"), nullable=False),
        sa.Column("share_scope", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{\"emergency_sms\": false, \"case_summary\": false}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("verification_status IN ('pending', 'mutually_verified', 'revoked')", name="ck_trusted_contacts_verification_status_valid"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], name="fk_trusted_contacts_owner_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_trusted_contacts"),
    )

    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("neutral_title", sa.String(length=120), nullable=False),
        sa.Column("detail_key", sa.String(length=64), nullable=False),
        sa.Column("related_run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("is_read", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["related_run_id"], ["ai_analysis_runs.id"], name="fk_notifications_related_run_id_ai_analysis_runs", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_notifications_user_id_users", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name="pk_notifications"),
    )
    op.create_index("idx_notifications_user_unread", "notifications", ["user_id", "is_read", sa.text("created_at DESC")], unique=False)

    op.create_table(
        "audit_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("event_type", sa.String(length=64), nullable=False),
        sa.Column("resource_type", sa.String(length=32), nullable=True),
        sa.Column("resource_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("outcome", sa.String(length=16), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("outcome IN ('success', 'denied', 'error')", name="ck_audit_events_outcome_valid"),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], name="fk_audit_events_actor_user_id_users", ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id", name="pk_audit_events"),
    )

    op.create_table(
        "educational_resources",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("language", sa.String(length=5), nullable=False),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("body_markdown", sa.Text(), nullable=False),
        sa.Column("source_url", sa.String(length=512), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("is_offline_cached", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.CheckConstraint("category IN ('academy_lesson', 'helpline', 'legal_directory', 'recovery_guide')", name="ck_educational_resources_category_valid"),
        sa.CheckConstraint("language IN ('en', 'si', 'ta')", name="ck_educational_resources_language_valid"),
        sa.PrimaryKeyConstraint("id", name="pk_educational_resources"),
        sa.UniqueConstraint("slug", name="uq_educational_resources_slug"),
    )
    op.create_index("idx_edu_cat_lang", "educational_resources", ["category", "language"], unique=False)


def downgrade() -> None:
    op.drop_index("idx_edu_cat_lang", table_name="educational_resources")
    op.drop_table("educational_resources")
    op.drop_table("audit_events")
    op.drop_index("idx_notifications_user_unread", table_name="notifications")
    op.drop_table("notifications")
    op.drop_table("trusted_contacts")
    op.drop_table("reports")
    op.drop_index("idx_relationships_case_state", table_name="incident_relationships")
    op.drop_table("incident_relationships")
    op.drop_index("idx_ai_runs_case_status", table_name="ai_analysis_runs")
    op.drop_table("ai_analysis_runs")
    op.drop_table("incident_evidence_links")
    op.drop_index("idx_evidence_case_hash", table_name="evidence_metadata")
    op.drop_table("evidence_metadata")
    op.drop_table("digital_entities")
    op.drop_index("idx_incidents_case_occurred", table_name="incidents")
    op.drop_table("incidents")
    op.drop_index("idx_consent_user_scope", table_name="consent_receipts")
    op.drop_table("consent_receipts")
    op.drop_index("idx_cases_owner_status", table_name="cases")
    op.drop_table("cases")
    op.drop_table("user_preferences")
    op.drop_index("idx_auth_sessions_user_active", table_name="auth_sessions")
    op.drop_table("auth_sessions")
    op.drop_table("user_profiles")
    op.drop_table("users")
