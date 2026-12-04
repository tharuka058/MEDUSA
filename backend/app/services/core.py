"""Domain operations for owner-scoped case, incident, and consent APIs."""

from uuid import uuid4

from sqlalchemy import func, select

from app.models import AIAnalysisRun, Case, ConsentReceipt, EvidenceMetadata, Incident, Report
from app.repositories.core import owned_cases, owned_incidents, require_owned
from app.services.auth import now

CASE_FIELDS = ("id", "case_code", "title", "status", "storage_mode", "safety_plan_progress", "created_at", "updated_at")
INCIDENT_FIELDS = (
    "id", "case_id", "title", "incident_type", "platform", "user_notes_ciphertext",
    "occurred_at", "timestamp_source", "review_status", "created_at", "updated_at",
)
CONSENT_FIELDS = (
    "id", "case_id", "scope", "purpose", "provider_disclosed", "granted",
    "policy_version", "granted_at", "revoked_at",
)
PROFILE_FIELDS = ("display_alias", "avatar_initials", "district_code")
PREFERENCE_FIELDS = ("language", "theme", "discreet_mode", "sensitive_notifications_enabled", "quick_exit_url")


def fields(record, names):
    return {key: getattr(record, key) for key in names}


def apply_patch(record, data):
    for key, value in data.model_dump(exclude_unset=True, mode="json").items():
        # Keep datetime and UUID values as native objects for SQLAlchemy.
        if key != "quick_exit_url":
            value = getattr(data, key)
        setattr(record, key, value)
    record.updated_at = now()


async def get_case(db, owner, case_id):
    return await require_owned(db, owned_cases(owner).where(Case.id == case_id))


async def case_details(db, owner, row):
    counts = {}
    for label, model in (
        ("incidents", Incident), ("evidence", EvidenceMetadata), ("ai_runs", AIAnalysisRun), ("reports", Report),
    ):
        counts[label] = await db.scalar(select(func.count()).select_from(model).where(
            model.case_id == row.id, model.owner_user_id == owner,
        ))
    return {**fields(row, CASE_FIELDS), "summary": counts}


async def create_case(db, owner, data):
    case = Case(owner_user_id=owner, case_code=f"MD-{uuid4().hex[:24]}", **data.model_dump())
    db.add(case)
    await db.flush()
    return case


async def get_incident(db, owner, case_id, incident_id):
    return await require_owned(db, owned_incidents(owner, case_id).where(Incident.id == incident_id))


async def create_incident(db, owner, case_id, data):
    await get_case(db, owner, case_id)
    incident = Incident(owner_user_id=owner, case_id=case_id, **data.model_dump())
    db.add(incident)
    await db.flush()
    return incident


async def create_consent(db, owner, data):
    if data.case_id is not None:
        await get_case(db, owner, data.case_id)
    receipt = ConsentReceipt(user_id=owner, **data.model_dump())
    db.add(receipt)
    await db.flush()
    return receipt


async def revoke_consent(db, owner, receipt_id):
    receipt = await require_owned(db, select(ConsentReceipt).where(
        ConsentReceipt.user_id == owner, ConsentReceipt.id == receipt_id,
    ).with_for_update())
    if receipt.revoked_at is None:
        receipt.revoked_at = now()
        await db.flush()
    return receipt
