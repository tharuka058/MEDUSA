"""SQLAlchemy 2.0 models for protection cases, incidents, entities, evidence metadata, and attack-chain links."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CHAR,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Case(Base):
    """Logical protection case container grouping incidents, evidence hashes, and reports."""

    __tablename__ = "cases"

    __table_args__ = (
        UniqueConstraint("id", "owner_user_id", name="uq_cases_scope"),
        CheckConstraint("status IN ('active', 'archived', 'pending_deletion')", name="status_valid"),
        CheckConstraint(
            "storage_mode IN ('device_only', 'metadata_sync', 'ciphertext_sync')",
            name="storage_mode_valid",
        ),
        Index("idx_cases_owner_status", "owner_user_id", "status", text("updated_at DESC")),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    owner_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    case_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, server_default=text("'active'"))
    storage_mode: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'device_only'")
    )
    safety_plan_progress: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    chain_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    recovery_plan: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    exposure_records: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class Incident(Base):
    """User-submitted incident timeline record."""

    __tablename__ = "incidents"

    __table_args__ = (
        UniqueConstraint("id", "case_id", "owner_user_id", name="uq_incidents_scope"),
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_incidents_case_scope", ondelete="CASCADE",
        ),
        CheckConstraint(
            "timestamp_source IN ('user_reported', 'device_clock', 'platform_ui')",
            name="timestamp_source_valid",
        ),
        CheckConstraint(
            "review_status IN ('open', 'reviewed', 'included_in_report')",
            name="review_status_valid",
        ),
        Index("idx_incidents_case_occurred", "case_id", text("occurred_at DESC")),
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
    incident_type: Mapped[str] = mapped_column(String(48), nullable=False)
    platform: Mapped[str | None] = mapped_column(String(64), nullable=True)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    user_notes_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    occurred_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    timestamp_source: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'user_reported'")
    )
    review_status: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'open'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class DigitalEntity(Base):
    """Observed handles, URLs, phones, or accounts within a case."""

    __tablename__ = "digital_entities"

    __table_args__ = (
        UniqueConstraint("incident_id", "identifier_hash", name="uq_digital_entities_observation"),
        Index("idx_digital_entities_incident", "incident_id"),
        ForeignKeyConstraint(
            ["incident_id", "case_id", "owner_user_id"], ["incidents.id", "incidents.case_id", "incidents.owner_user_id"],
            name="fk_digital_entities_incident_scope", ondelete="CASCADE",
        ),
        UniqueConstraint("id", "case_id", "owner_user_id", name="uq_digital_entities_scope"),
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_digital_entities_case_scope", ondelete="CASCADE",
        ),
        CheckConstraint(
            "entity_type IN ('handle', 'url', 'phone', 'email', 'account_id')",
            name="entity_type_valid",
        ),
        CheckConstraint(
            "source_type IN ('user_confirmed', 'ai_extracted')",
            name="source_type_valid",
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
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False)
    incident_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    identifier_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    display_label: Mapped[str] = mapped_column(String(180), nullable=False)
    platform: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_type: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'user_confirmed'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class EvidenceMetadata(Base):
    """Metadata and SHA-256 digests for client-side AES-256-GCM encrypted evidence."""

    __tablename__ = "evidence_metadata"

    __table_args__ = (
        UniqueConstraint("id", "case_id", "owner_user_id", name="uq_evidence_metadata_scope"),
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_evidence_metadata_case_scope", ondelete="CASCADE",
        ),
        CheckConstraint(
            "modality IN ('image', 'message', 'audio', 'web_capture', 'document')",
            name="modality_valid",
        ),
        CheckConstraint("byte_size > 0", name="byte_size_positive"),
        CheckConstraint("sha256_hash ~ '^[0-9a-fA-F]{64}$'", name="sha256_hex_valid"),
        UniqueConstraint("case_id", "evidence_code", name="uq_evidence_case_code"),
        Index("idx_evidence_case_hash", "case_id", "sha256_hash"),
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
    evidence_code: Mapped[str] = mapped_column(String(24), nullable=False)
    modality: Mapped[str] = mapped_column(String(24), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    byte_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    encryption_alg: Mapped[str] = mapped_column(
        String(32), nullable=False, server_default=text("'AES-256-GCM'")
    )
    encryption_iv_b64: Mapped[str] = mapped_column(String(64), nullable=False)
    local_vault_key_ref: Mapped[str] = mapped_column(String(128), nullable=False)
    exif_stripped: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    redacted_copy_exists: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class IncidentEvidenceLink(Base):
    """Many-to-many association between incidents and evidence metadata items."""

    __tablename__ = "incident_evidence_links"

    __table_args__ = (
        ForeignKeyConstraint(
            ["incident_id", "case_id", "owner_user_id"],
            ["incidents.id", "incidents.case_id", "incidents.owner_user_id"],
            name="fk_incident_evidence_links_incident_scope", ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["evidence_id", "case_id", "owner_user_id"],
            ["evidence_metadata.id", "evidence_metadata.case_id", "evidence_metadata.owner_user_id"],
            name="fk_incident_evidence_links_evidence_scope", ondelete="CASCADE",
        ),
    )

    incident_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), primary_key=True
    )
    evidence_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("evidence_metadata.id", ondelete="CASCADE"),
        primary_key=True,
    )
    owner_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    case_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class IncidentRelationship(Base):
    """Attack-chain edge linking two incidents with provenance and user confirmation state."""

    __tablename__ = "incident_relationships"

    __table_args__ = (
        UniqueConstraint("case_id", "dedupe_key", name="uq_relationships_case_pair"),
        ForeignKeyConstraint(
            ["case_id", "owner_user_id"],
            ["cases.id", "cases.owner_user_id"],
            name="fk_incident_relationships_case_scope", ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["source_incident_id", "case_id", "owner_user_id"],
            ["incidents.id", "incidents.case_id", "incidents.owner_user_id"],
            name="fk_incident_relationships_source_scope", ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["target_incident_id", "case_id", "owner_user_id"],
            ["incidents.id", "incidents.case_id", "incidents.owner_user_id"],
            name="fk_incident_relationships_target_scope", ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["supporting_entity_id", "case_id", "owner_user_id"],
            ["digital_entities.id", "digital_entities.case_id", "digital_entities.owner_user_id"],
            name="fk_incident_relationships_entity_scope",
        ),
        ForeignKeyConstraint(
            ["ai_run_id", "case_id", "owner_user_id"],
            ["ai_analysis_runs.id", "ai_analysis_runs.case_id", "ai_analysis_runs.owner_user_id"],
            name="fk_incident_relationships_run_scope",
        ),
        CheckConstraint(
            "provenance_source IN ('user_created', 'rule_engine', 'ai_suggested')",
            name="provenance_source_valid",
        ),
        CheckConstraint(
            "confirmation_state IN ('suggested', 'confirmed', 'rejected')",
            name="confirmation_state_valid",
        ),
        CheckConstraint("source_incident_id <> target_incident_id", name="no_self_loop"),
        Index("idx_relationships_case_state", "case_id", "confirmation_state"),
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
    source_incident_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False
    )
    target_incident_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False
    )
    relationship_type: Mapped[str] = mapped_column(String(48), nullable=False)
    provenance_source: Mapped[str] = mapped_column(String(24), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_records: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    dedupe_key: Mapped[str | None] = mapped_column(String(80))
    rule_version: Mapped[str | None] = mapped_column(String(48))
    workflow_version: Mapped[str | None] = mapped_column(String(48))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    supporting_entity_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("digital_entities.id", ondelete="SET NULL"), nullable=True
    )
    confirmation_state: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default=text("'suggested'")
    )
    ai_run_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("ai_analysis_runs.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
