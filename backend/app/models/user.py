"""SQLAlchemy 2.0 models for users, profiles, authentication sessions, and preferences."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import CHAR, Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import CITEXT, JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class User(Base):
    """Core pseudonymous account identity."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('survivor', 'admin')", name="role_valid"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    email: Mapped[str] = mapped_column(CITEXT(), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, server_default=text("'survivor'"))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class UserProfile(Base):
    """Non-identifying user profile metadata."""

    __tablename__ = "user_profiles"

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    display_alias: Mapped[str] = mapped_column(String(80), nullable=False)
    avatar_initials: Mapped[str] = mapped_column(String(4), nullable=False, server_default=text("'ME'"))
    district_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class AuthSession(Base):
    """Opaque refresh-token family session store for rotation and reuse detection."""

    __tablename__ = "auth_sessions"
    __table_args__ = (
        Index(
            "idx_auth_sessions_user_active",
            "user_id",
            "expires_at",
            postgresql_where=text("revoked_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_family_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), nullable=False)
    refresh_token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    device_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    ip_prefix: Mapped[str | None] = mapped_column(String(45), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revocation_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )


class PasswordResetToken(Base):
    """SHA-256 digest of a single-use, short-lived reset token. The raw token is never stored."""

    __tablename__ = "password_reset_tokens"
    __table_args__ = (
        UniqueConstraint("token_hash"),
        CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash_hex"),
        CheckConstraint(
            "expires_at > created_at AND expires_at <= created_at + interval '1 hour'", name="short_lived",
        ),
        CheckConstraint(
            "(used_at IS NULL AND invalidated_reason IS NULL) OR "
            "(used_at IS NOT NULL AND invalidated_reason IN ('used', 'superseded'))",
            name="single_use",
        ),
        Index("idx_password_reset_tokens_user_created", "user_id", text("created_at DESC")),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(CHAR(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invalidated_reason: Mapped[str | None] = mapped_column(String(24), nullable=True)


class UserPreference(Base):
    """Synced UI language, theme, discreet mode, and quick-exit preferences."""

    __tablename__ = "user_preferences"
    __table_args__ = (
        CheckConstraint("language IN ('en', 'si', 'ta')", name="language_valid"),
        CheckConstraint("theme IN ('light', 'dark')", name="theme_valid"),
    )

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    language: Mapped[str] = mapped_column(String(5), nullable=False, server_default=text("'en'"))
    theme: Mapped[str] = mapped_column(String(10), nullable=False, server_default=text("'light'"))
    discreet_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("false"))
    sensitive_notifications_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    quick_exit_url: Mapped[str] = mapped_column(
        String(255), nullable=False, server_default=text("'https://www.google.com'")
    )
    privacy_audit: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    academy_progress: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
