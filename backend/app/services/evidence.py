"""Consent-gated evidence metadata. Originals and descriptive text stay on the device."""

from uuid import uuid4

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import ApiError
from app.models import Case, ConsentReceipt, EvidenceMetadata, IncidentEvidenceLink
from app.repositories.core import owned_cases, require_owned
from app.repositories.evidence import owned_evidence
from app.services.auth import now
from app.services.core import get_incident

FIELDS = (
    "id", "case_id", "evidence_code", "modality", "mime_type", "byte_size",
    "sha256_hash", "encryption_alg", "encryption_iv_b64", "local_vault_key_ref",
    "exif_stripped", "redacted_copy_exists", "captured_at", "created_at",
)


async def require_sync_consent(db, owner, case_id):
    case = await require_owned(db, owned_cases(owner).where(Case.id == case_id).with_for_update(read=True))
    if case.storage_mode == "device_only":
        raise ApiError(403, "CONSENT_REQUIRED", "Enable metadata sync for this case and grant consent first.")
    receipt = await db.scalar(
        select(ConsentReceipt.id).where(
            ConsentReceipt.user_id == owner, ConsentReceipt.scope == "metadata_sync",
            or_(ConsentReceipt.case_id == case.id, ConsentReceipt.case_id.is_(None)),
            ConsentReceipt.granted.is_(True), ConsentReceipt.granted_at <= now(),
            ConsentReceipt.revoked_at.is_(None),
        ).order_by(ConsentReceipt.granted_at.desc()).limit(1).with_for_update(read=True)
    )
    if receipt is None:
        raise ApiError(403, "CONSENT_REQUIRED", "Enable metadata sync for this case and grant consent first.")


async def get_evidence(db, owner, case_id, evidence_id):
    return await require_owned(db, owned_evidence(owner, case_id).where(EvidenceMetadata.id == evidence_id))


async def create_evidence(db, owner, case_id, data):
    await require_sync_consent(db, owner, case_id)
    evidence_id = data.id or uuid4()
    attributes = data.model_dump(exclude={"id"})
    attributes["local_vault_key_ref"] = str(data.local_vault_key_ref)
    result = await db.scalar(
        insert(EvidenceMetadata).values(
            id=evidence_id, owner_user_id=owner, case_id=case_id, evidence_code=f"EV-{uuid4().hex[:20]}",
            **attributes,
        ).on_conflict_do_nothing(index_elements=["id"]).returning(EvidenceMetadata.id)
    )
    row = await get_evidence(db, owner, case_id, evidence_id)
    if result is None and any(getattr(row, field) != value for field, value in attributes.items()):
        raise ApiError(409, "CONFLICT", "This metadata identifier already refers to a different item.")
    return row


async def attach(db, owner, case_id, incident_id, evidence_id):
    await require_sync_consent(db, owner, case_id)
    await get_evidence(db, owner, case_id, evidence_id)
    await get_incident(db, owner, case_id, incident_id)
    await db.execute(
        insert(IncidentEvidenceLink).values(
            evidence_id=evidence_id, incident_id=incident_id, owner_user_id=owner, case_id=case_id,
        ).on_conflict_do_nothing(index_elements=["incident_id", "evidence_id"])
    )
