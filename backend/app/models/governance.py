"""SQLAlchemy 2.0 models for consent, AI runs, reports, contacts, alerts, audit logs, and resources."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CHAR,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ConsentReceipt(Base):
    """Granular, versioned, revocable opt-in consent record."""

    __tablename__ = "consent_receipts"

    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uq_consent_receipts_owner"),
        ForeignKeyConstraint(
            ["case_id", "user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_consent_receipts_case_scope", ondelete="CASCADE",
        ),
        CheckConstraint(
            "scope IN ('local_storage', 'metadata_sync', 'ai_text_analysis', "
            "'ai_image_screening', 'trusted_circle_share', 'emergency_sms_location')",
            name="scope_valid",
        ),
        Index("idx_consent_user_scope", "user_id", "scope", "granted", "revoked_at"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    case_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), nullable=True
    )
    scope: Mapped[str] = mapped_column(String(48), nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    provider_disclosed: Mapped[str | None] = mapped_column(String(64), nullable=True)
    granted: Mapped[bool] = mapped_column(Boolean, nullable=False)
    policy_version: Mapped[str] = mapped_column(String(24), nullable=False)
    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AIAnalysisRun(Base):
    """Consent-gated, bounded LangGraph analysis execution record."""

    __tablename__ = "ai_analysis_runs"

    __table_args__ = (
        Index("idx_ai_analysis_runs_incident", "incident_id"),
        ForeignKeyConstraint(
            ["incident_id", "case_id", "owner_user_id"], ["incidents.id", "incidents.case_id", "incidents.owner_user_id"],
            name="fk_ai_analysis_runs_incident_scope", ondelete="CASCADE",
        ),
        UniqueConstraint("id", "case_id", "owner_user_id", name="uq_ai_analysis_runs_scope"),
        UniqueConstraint("id", "owner_user_id", name="uq_ai_analysis_runs_owner"),
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_ai_analysis_runs_case_scope", ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["consent_receipt_id", "owner_user_id"],
            ["consent_receipts.id", "consent_receipts.user_id"],
            name="fk_ai_analysis_runs_consent_owner_scope",
        ),
        CheckConstraint("input_language IN ('en', 'si', 'ta', 'mixed')", name="input_language_valid"),
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'failed', 'cancelled')",
            name="status_valid",
        ),
        Index("idx_ai_runs_case_status", "case_id", "status", text("created_at DESC")),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    case_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), nullable=False
    )
    owner_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    consent_receipt_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), nullable=False
    )
    workflow_name: Mapped[str] = mapped_column(String(64), nullable=False)
    incident_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    input_language: Mapped[str] = mapped_column(String(8), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'queued'"))
    model_provider: Mapped[str] = mapped_column(String(48), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    findings_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    review_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Report(Base):
    """User-reviewed dossier export manifest (never auto-submitted)."""

    __tablename__ = "reports"

    __table_args__ = (
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_reports_case_scope", ondelete="CASCADE",
        ),
        CheckConstraint(
            "status IN ('draft', 'user_reviewed', 'exported')",
            name="status_valid",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    case_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("cases.id", ondelete="CASCADE"), nullable=False
    )
    owner_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    destination_type: Mapped[str] = mapped_column(String(48), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'draft'"))
    selected_incident_ids: Mapped[list[UUID]] = mapped_column(
        ARRAY(PG_UUID(as_uuid=True)), nullable=False, server_default=text("'{}'::uuid[]")
    )
    selected_evidence_ids: Mapped[list[UUID]] = mapped_column(
        ARRAY(PG_UUID(as_uuid=True)), nullable=False, server_default=text("'{}'::uuid[]")
    )
    manifest_sha256: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    draft_options: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    reviewed_digest: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    limitations_acknowledged: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    exported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TrustedContact(Base):
    """Mutually verified support circle contacts with selective sharing flags."""

    __tablename__ = "trusted_contacts"
    __table_args__ = (
        CheckConstraint(
            "verification_status IN ('pending', 'mutually_verified', 'revoked')",
            name="verification_status_valid",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    owner_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    alias: Mapped[str] = mapped_column(String(80), nullable=False)
    contact_channel_ciphertext: Mapped[str] = mapped_column(Text, nullable=False)
    verification_status: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'pending'")
    )
    share_scope: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'{\"emergency_sms\": false, \"case_summary\": false}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class ContactVerification(Base):
    """Short-lived mutual verification check between two accounts' contact entries.

    Rows are deleted when the check ends; joining and confirming happen in definer functions.
    """

    __tablename__ = "contact_verifications"
    __table_args__ = (
        UniqueConstraint("code_hash"),
        UniqueConstraint("initiator_contact_id"),
        UniqueConstraint("responder_contact_id"),
        CheckConstraint(
            "code_hash ~ '^[0-9a-f]{64}$' AND initiator_nonce ~ '^[0-9a-f]{64}$' "
            "AND (responder_nonce IS NULL OR responder_nonce ~ '^[0-9a-f]{64}$')",
            name="hex",
        ),
        CheckConstraint(
            "expires_at > created_at AND expires_at <= created_at + interval '30 minutes'", name="short_lived"
        ),
        CheckConstraint(
            "(responder_user_id IS NULL AND responder_contact_id IS NULL AND responder_nonce IS NULL "
            "AND initiator_confirmed_at IS NULL AND responder_confirmed_at IS NULL) OR "
            "(responder_user_id IS NOT NULL AND responder_contact_id IS NOT NULL AND responder_nonce IS NOT NULL "
            "AND responder_user_id <> initiator_user_id)",
            name="joined",
        ),
        Index("idx_contact_verifications_responder", "responder_user_id"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    initiator_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    initiator_contact_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("trusted_contacts.id", ondelete="CASCADE"), nullable=False
    )
    code_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    initiator_nonce: Mapped[str] = mapped_column(
        CHAR(64), nullable=False, server_default=text("encode(gen_random_bytes(32), 'hex')")
    )
    responder_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE")
    )
    responder_contact_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("trusted_contacts.id", ondelete="CASCADE")
    )
    responder_nonce: Mapped[str | None] = mapped_column(CHAR(64))
    initiator_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    responder_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Notification(Base):
    """Discreet-safe notification record (sensitive details excluded)."""

    __tablename__ = "notifications"

    __table_args__ = (
        ForeignKeyConstraint(
            ["related_run_id", "user_id"],
            ["ai_analysis_runs.id", "ai_analysis_runs.owner_user_id"],
            name="fk_notifications_run_owner_scope", ondelete="CASCADE",
        ),
        Index("idx_notifications_user_unread", "user_id", "is_read", text("created_at DESC")),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    neutral_title: Mapped[str] = mapped_column(String(120), nullable=False)
    detail_key: Mapped[str] = mapped_column(String(64), nullable=False)
    related_run_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("ai_analysis_runs.id", ondelete="CASCADE"), nullable=True
    )
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class AuditEvent(Base):
    """Privacy-preserving security audit log (never stores raw messages, evidence, or PII)."""

    __tablename__ = "audit_events"
    __table_args__ = (
        CheckConstraint("outcome IN ('success', 'denied', 'error')", name="outcome_valid"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    actor_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    resource_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    resource_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    outcome: Mapped[str] = mapped_column(String(16), nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class EducationalResource(Base):
    """Public trilingual safety academy lessons, helplines, and official legal directory."""

    __tablename__ = "educational_resources"
    __table_args__ = (
        CheckConstraint(
            "category IN ('academy_lesson', 'helpline', 'legal_directory', 'recovery_guide')",
            name="category_valid",
        ),
        CheckConstraint("language IN ('en', 'si', 'ta')", name="language_valid"),
        Index("idx_edu_cat_lang", "category", "language"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    language: Mapped[str] = mapped_column(String(5), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    body_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_offline_cached: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
