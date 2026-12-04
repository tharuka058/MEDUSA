"""Idempotent fictional demonstration seed data for MEDUSA PostgreSQL database."""

from datetime import datetime, timezone
import hashlib
from pathlib import Path
from secrets import token_hex, token_urlsafe
import sys
from uuid import UUID

from argon2 import PasswordHasher
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

DATABASE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = DATABASE_DIR.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.models import (  # noqa: E402
    AIAnalysisRun,
    AuditEvent,
    AuthSession,
    Case,
    ConsentReceipt,
    DigitalEntity,
    EducationalResource,
    EvidenceMetadata,
    Incident,
    IncidentEvidenceLink,
    IncidentRelationship,
    Notification,
    Report,
    TrustedContact,
    User,
    UserPreference,
    UserProfile,
)

AMARA_ID = UUID("11111111-1111-4111-8111-111111111101")
NIMALI_ID = UUID("22222222-2222-4222-8222-222222222202")
AMARA_CASE_ID = UUID("33333333-3333-4333-8333-333333333301")
NIMALI_CASE_ID = UUID("33333333-3333-4333-8333-333333333302")

INCIDENT_1_ID = UUID("44444444-4444-4444-8444-444444444401")
INCIDENT_2_ID = UUID("44444444-4444-4444-8444-444444444402")
INCIDENT_3_ID = UUID("44444444-4444-4444-8444-444444444403")
NIMALI_INCIDENT_ID = UUID("44444444-4444-4444-8444-444444444409")

ENTITY_1_ID = UUID("55555555-5555-4555-8555-555555555501")
EVIDENCE_1_ID = UUID("66666666-6666-4666-8666-666666666601")
EVIDENCE_2_ID = UUID("66666666-6666-4666-8666-666666666602")
NIMALI_EVIDENCE_ID = UUID("66666666-6666-4666-8666-666666666609")

CONSENT_AI_ID = UUID("77777777-7777-4777-8777-777777777701")
CONSENT_SYNC_ID = UUID("77777777-7777-4777-8777-777777777702")
AI_RUN_1_ID = UUID("88888888-8888-4888-8888-888888888801")
REL_1_ID = UUID("99999999-9999-4999-8999-999999999901")
REL_2_ID = UUID("99999999-9999-4999-8999-999999999902")
REPORT_1_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01")
CONTACT_1_ID = UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01")
SESSION_1_ID = UUID("cccccccc-cccc-4ccc-8ccc-cccccccccc01")
NOTIF_1_ID = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddd01")
AUDIT_1_ID = UUID("eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01")


def seed_database() -> None:
    """Populate PostgreSQL with fictional demonstration users, cases, and trilingual resources."""
    migrator_url = get_settings().connection_url(migration=True)
    engine = create_engine(migrator_url, poolclass=NullPool)
    ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
    now = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)

    with Session(engine) as session:
        # 1. Fictional Demo Users
        if not session.get(User, AMARA_ID):
            session.add(
                User(
                    id=AMARA_ID,
                    email="amara.demo@medusa.local",
                    password_hash=ph.hash(token_urlsafe(32)),
                    role="survivor",
                    is_active=True,
                    email_verified_at=now,
                )
            )
        if not session.get(User, NIMALI_ID):
            session.add(
                User(
                    id=NIMALI_ID,
                    email="nimali.demo@medusa.local",
                    password_hash=ph.hash(token_urlsafe(32)),
                    role="survivor",
                    is_active=True,
                    email_verified_at=now,
                )
            )
        session.flush()

        # Profiles & Preferences
        if not session.get(UserProfile, AMARA_ID):
            session.add(
                UserProfile(
                    user_id=AMARA_ID,
                    display_alias="Amara (Demo)",
                    avatar_initials="AM",
                    district_code="LK-21",
                )
            )
        if not session.get(UserProfile, NIMALI_ID):
            session.add(
                UserProfile(
                    user_id=NIMALI_ID,
                    display_alias="Nimali (Demo)",
                    avatar_initials="NM",
                    district_code="LK-11",
                )
            )
        if not session.get(UserPreference, AMARA_ID):
            session.add(
                UserPreference(
                    user_id=AMARA_ID,
                    language="en",
                    theme="light",
                    discreet_mode=True,
                    sensitive_notifications_enabled=False,
                )
            )
        if not session.get(UserPreference, NIMALI_ID):
            session.add(
                UserPreference(
                    user_id=NIMALI_ID,
                    language="si",
                    theme="dark",
                    discreet_mode=True,
                    sensitive_notifications_enabled=False,
                )
            )
        if not session.get(AuthSession, SESSION_1_ID):
            session.add(
                AuthSession(
                    id=SESSION_1_ID,
                    user_id=AMARA_ID,
                    token_family_id=UUID("cccccccc-0000-4ccc-8ccc-000000000001"),
                    refresh_token_hash=token_hex(32),
                    device_label="Demo Mobile PWA",
                    ip_prefix="127.0.0.0/24",
                    expires_at=datetime(2026, 12, 15, 9, 0, tzinfo=timezone.utc),
                )
            )
        session.flush()

        # 2. Fictional Cases
        if not session.get(Case, AMARA_CASE_ID):
            session.add(
                Case(
                    id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    case_code="MD-2026-0419",
                    title="Fictional Demo Case - Impersonation & Coercion",
                    status="active",
                    storage_mode="metadata_sync",
                    safety_plan_progress={"steps_completed": 3, "total_steps": 5},
                )
            )
        if not session.get(Case, NIMALI_CASE_ID):
            session.add(
                Case(
                    id=NIMALI_CASE_ID,
                    owner_user_id=NIMALI_ID,
                    case_code="MD-2026-0420",
                    title="Fictional Demo Case - Isolated Tenant Verification",
                    status="active",
                    storage_mode="device_only",
                    safety_plan_progress={"steps_completed": 1, "total_steps": 5},
                )
            )
        session.flush()

        # 3. Consent Receipts
        if not session.get(ConsentReceipt, CONSENT_AI_ID):
            session.add(
                ConsentReceipt(
                    id=CONSENT_AI_ID,
                    user_id=AMARA_ID,
                    case_id=AMARA_CASE_ID,
                    scope="ai_text_analysis",
                    purpose="Analyze fictional user-approved excerpt for demonstration purposes.",
                    provider_disclosed="local_rules",
                    granted=True,
                    policy_version="2026-12-v1",
                    granted_at=min(now, datetime.now(timezone.utc)),
                )
            )
        if not session.get(ConsentReceipt, CONSENT_SYNC_ID):
            session.add(
                ConsentReceipt(
                    id=CONSENT_SYNC_ID,
                    user_id=AMARA_ID,
                    case_id=AMARA_CASE_ID,
                    scope="metadata_sync",
                    purpose="Store pseudonymous evidence hashes without plaintext files.",
                    provider_disclosed="medusa_postgres",
                    granted=True,
                    policy_version="2026-12-v1",
                    granted_at=now,
                )
            )
        session.flush()

        # 4. Fictional Incidents
        for inc_id, case_id, owner_id, itype, platform, title, occ in [
            (
                INCIDENT_1_ID,
                AMARA_CASE_ID,
                AMARA_ID,
                "impersonation",
                "Instagram",
                "Fictional lookalike profile reusing portrait photo",
                datetime(2026, 11, 20, 14, 32, tzinfo=timezone.utc),
            ),
            (
                INCIDENT_2_ID,
                AMARA_CASE_ID,
                AMARA_ID,
                "harassment",
                "WhatsApp",
                "Fictional repeated unwanted messages from unknown handle",
                datetime(2026, 11, 22, 21, 8, tzinfo=timezone.utc),
            ),
            (
                INCIDENT_3_ID,
                AMARA_CASE_ID,
                AMARA_ID,
                "coercion",
                "Telegram",
                "Fictional coercive demand referencing fake media",
                datetime(2026, 11, 24, 9, 14, tzinfo=timezone.utc),
            ),
            (
                NIMALI_INCIDENT_ID,
                NIMALI_CASE_ID,
                NIMALI_ID,
                "harassment",
                "Facebook",
                "Fictional isolated incident for Nimali",
                datetime(2026, 11, 25, 10, 0, tzinfo=timezone.utc),
            ),
        ]:
            if not session.get(Incident, inc_id):
                session.add(
                    Incident(
                        id=inc_id,
                        case_id=case_id,
                        owner_user_id=owner_id,
                        incident_type=itype,
                        platform=platform,
                        title=title,
                        occurred_at=occ,
                        timestamp_source="user_reported",
                        review_status="reviewed",
                    )
                )
        session.flush()

        # 5. Digital Entities & Hash-Only Evidence Metadata
        if not session.get(DigitalEntity, ENTITY_1_ID):
            session.add(
                DigitalEntity(
                    id=ENTITY_1_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    entity_type="handle",
                    identifier_hash=hashlib.sha256(b"@demo_handle_example").hexdigest(),
                    display_label="@demo_handle_***",
                    platform="Instagram",
                    source_type="user_confirmed",
                )
            )

        for ev_id, case_id, owner_id, code, mod, mime, size, digest, iv, ref in [
            (
                EVIDENCE_1_ID,
                AMARA_CASE_ID,
                AMARA_ID,
                "EV-0028",
                "image",
                "image/png",
                245120,
                hashlib.sha256(b"fictional-screenshot-ev-0028").hexdigest(),
                "ZGVtb2l2MDAyOA==",
                "idb://vault/amara/ev-0028",
            ),
            (
                EVIDENCE_2_ID,
                AMARA_CASE_ID,
                AMARA_ID,
                "EV-0027",
                "message",
                "application/json",
                18432,
                hashlib.sha256(b"fictional-message-export-ev-0027").hexdigest(),
                "ZGVtb2l2MDAyNw==",
                "idb://vault/amara/ev-0027",
            ),
            (
                NIMALI_EVIDENCE_ID,
                NIMALI_CASE_ID,
                NIMALI_ID,
                "EV-0001",
                "image",
                "image/webp",
                102400,
                hashlib.sha256(b"fictional-nimali-ev-0001").hexdigest(),
                "ZGVtb2l2MDAwMQ==",
                "idb://vault/nimali/ev-0001",
            ),
        ]:
            if not session.get(EvidenceMetadata, ev_id):
                session.add(
                    EvidenceMetadata(
                        id=ev_id,
                        case_id=case_id,
                        owner_user_id=owner_id,
                        evidence_code=code,
                        modality=mod,
                        mime_type=mime,
                        byte_size=size,
                        sha256_hash=digest,
                        encryption_alg="AES-256-GCM",
                        encryption_iv_b64=iv,
                        local_vault_key_ref=ref,
                        exif_stripped=True,
                    )
                )
        session.flush()

        if not session.get(IncidentEvidenceLink, (INCIDENT_1_ID, EVIDENCE_1_ID)):
            session.add(
                IncidentEvidenceLink(
                    incident_id=INCIDENT_1_ID,
                    evidence_id=EVIDENCE_1_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                )
            )
        if not session.get(IncidentEvidenceLink, (INCIDENT_2_ID, EVIDENCE_2_ID)):
            session.add(
                IncidentEvidenceLink(
                    incident_id=INCIDENT_2_ID,
                    evidence_id=EVIDENCE_2_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                )
            )

        # 6. AI Analysis Run & Attack-Chain Relationships
        if not session.get(AIAnalysisRun, AI_RUN_1_ID):
            session.add(
                AIAnalysisRun(
                    id=AI_RUN_1_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    consent_receipt_id=CONSENT_AI_ID,
                    workflow_name="attack_chain_suggest",
                    input_language="en",
                    status="completed",
                    model_provider="local_rules",
                    model_version="rules-v1",
                    findings_json={
                        "observed_categories": ["impersonation", "coercion"],
                        "uncertainty_level": "medium",
                        "missing_context": ["Account authorship cannot be verified from screenshots alone."],
                    },
                    duration_ms=42,
                    completed_at=now,
                )
            )
        session.flush()

        if not session.get(IncidentRelationship, REL_1_ID):
            session.add(
                IncidentRelationship(
                    id=REL_1_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    source_incident_id=INCIDENT_1_ID,
                    target_incident_id=INCIDENT_2_ID,
                    relationship_type="shared_handle",
                    provenance_source="rule_engine",
                    explanation="Same user-confirmed handle referenced across both fictional incidents.",
                    supporting_entity_id=ENTITY_1_ID,
                    confirmation_state="confirmed",
                    ai_run_id=AI_RUN_1_ID,
                )
            )
        if not session.get(IncidentRelationship, REL_2_ID):
            session.add(
                IncidentRelationship(
                    id=REL_2_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    source_incident_id=INCIDENT_2_ID,
                    target_incident_id=INCIDENT_3_ID,
                    relationship_type="escalation_sequence",
                    provenance_source="ai_suggested",
                    explanation="Chronological follow-up within 48 hours; requires user verification.",
                    confirmation_state="suggested",
                    ai_run_id=AI_RUN_1_ID,
                )
            )

        # 7. Report, Trusted Contact, Notification, Audit Event
        if not session.get(Report, REPORT_1_ID):
            session.add(
                Report(
                    id=REPORT_1_ID,
                    case_id=AMARA_CASE_ID,
                    owner_user_id=AMARA_ID,
                    destination_type="sri_lanka_cert",
                    status="draft",
                    selected_incident_ids=[INCIDENT_1_ID, INCIDENT_2_ID],
                    selected_evidence_ids=[EVIDENCE_1_ID, EVIDENCE_2_ID],
                    limitations_acknowledged=False,
                )
            )
        if not session.get(TrustedContact, CONTACT_1_ID):
            session.add(
                TrustedContact(
                    id=CONTACT_1_ID,
                    owner_user_id=AMARA_ID,
                    alias="LK (Demo Contact)",
                    contact_channel_ciphertext="AESGCM:demo-ciphertext-placeholder",
                    verification_status="mutually_verified",
                    share_scope={"emergency_sms": True, "case_summary": False},
                )
            )
        if not session.get(Notification, NOTIF_1_ID):
            session.add(
                Notification(
                    id=NOTIF_1_ID,
                    user_id=AMARA_ID,
                    category="ai_job_status",
                    neutral_title="Update ready",
                    detail_key="analysis.completed",
                    related_run_id=AI_RUN_1_ID,
                    is_read=False,
                )
            )
        if not session.get(AuditEvent, AUDIT_1_ID):
            session.add(
                AuditEvent(
                    id=AUDIT_1_ID,
                    actor_user_id=AMARA_ID,
                    event_type="seed.demo_initialized",
                    resource_type="case",
                    resource_id=AMARA_CASE_ID,
                    outcome="success",
                    metadata_json={"mode": "fictional_demo"},
                )
            )

        # 8. Trilingual Educational Resources & Sri Lanka Emergency Directory
        resources = [
            (
                "sl-emergency-directory-en",
                "helpline",
                "en",
                "Sri Lanka Emergency & Digital Safety Directory",
                "Police Emergency: 119 | Police Children & Women Bureau: 109 / 011 244 4444 | "
                "Sri Lanka CERT: 101 | Women Helpline: 1938 | NCPA: 1929 | Suwa Seriya Ambulance: 1990 | "
                "Women In Need: 011 267 2321 / 077 723 6516.",
                "https://www.cert.gov.lk",
            ),
            (
                "sl-emergency-directory-si",
                "helpline",
                "si",
                "ශ්‍රී ලංකා හදිසි සහ ඩිජිටල් ආරක්ෂණ නාමාවලිය",
                "පොලිස් හදිසි ඇමතුම්: 119 | ළමා හා කාන්තා කාර්යාංශය: 109 / 011 244 4444 | "
                "ශ්‍රී ලංකා CERT: 101 | කාන්තා උපකාරක සේවය: 1938 | NCPA: 1929 | සුව සැරිය: 1990.",
                "https://www.cert.gov.lk",
            ),
            (
                "sl-emergency-directory-ta",
                "helpline",
                "ta",
                "இலங்கை அவசர மற்றும் டிஜிட்டல் பாதுகாப்பு விபரம்",
                "காவல்துறை அவசரம்: 119 | சிறுவர் மற்றும் பெண்கள் பணியகம்: 109 / 011 244 4444 | "
                "இலங்கை CERT: 101 | பெண்கள் உதவி எண்: 1938 | NCPA: 1929 | சுவ செரிய: 1990.",
                "https://www.cert.gov.lk",
            ),
            (
                "academy-evidence-preservation-en",
                "academy_lesson",
                "en",
                "How to Preserve Digital Evidence Safely",
                "Keep original unedited files encrypted, record dates and visible account URLs, "
                "and verify SHA-256 hashes before sharing redacted copies via SafeShare.",
                None,
            ),
        ]
        for slug, cat, lang, title, body, url in resources:
            existing = session.scalar(select(EducationalResource).where(EducationalResource.slug == slug))
            if not existing:
                session.add(
                    EducationalResource(
                        slug=slug,
                        category=cat,
                        language=lang,
                        title=title,
                        body_markdown=body,
                        source_url=url,
                        verified_at=now,
                        is_offline_cached=True,
                    )
                )

        session.commit()


if __name__ == "__main__":
    seed_database()
    print("Fictional demonstration seed data applied successfully.")
