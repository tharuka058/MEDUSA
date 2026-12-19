"""Export all SQLAlchemy 2.0 models for Alembic metadata discovery."""

from app.models.base import Base
from app.models.case import (
    Case,
    DigitalEntity,
    EvidenceMetadata,
    Incident,
    IncidentEvidenceLink,
    IncidentRelationship,
)
from app.models.governance import (
    AIAnalysisRun,
    AuditEvent,
    ConsentReceipt,
    ContactVerification,
    EducationalResource,
    Notification,
    Report,
    TrustedContact,
)
from app.models.user import AuthSession, PasswordResetToken, User, UserPreference, UserProfile

__all__ = [
    "Base",
    "User",
    "UserProfile",
    "AuthSession",
    "PasswordResetToken",
    "UserPreference",
    "Case",
    "Incident",
    "DigitalEntity",
    "EvidenceMetadata",
    "IncidentEvidenceLink",
    "IncidentRelationship",
    "ConsentReceipt",
    "AIAnalysisRun",
    "Report",
    "TrustedContact",
    "ContactVerification",
    "Notification",
    "AuditEvent",
    "EducationalResource",
]
