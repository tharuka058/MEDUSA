"""Domain operations for owner-scoped case, incident, and consent APIs."""

from uuid import uuid4

from sqlalchemy import func, or_, select

from app.models import (
    AIAnalysisRun, Case, ConsentReceipt, EvidenceMetadata, Incident, IncidentEvidenceLink, IncidentRelationship, Report,
)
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


async def incident_log(
    db, owner, pagination, *, case_id=None, search=None, incident_type=None, review_status=None,
    occurred_from=None, occurred_to=None, newest_first=True,
):
    """Cross-case incident timeline. Undated incidents use the time they were recorded."""
    timeline_at = func.coalesce(Incident.occurred_at, Incident.created_at)
    evidence = select(func.count()).select_from(IncidentEvidenceLink).where(
        IncidentEvidenceLink.incident_id == Incident.id, IncidentEvidenceLink.owner_user_id == owner,
    ).scalar_subquery()

    def relationships(state):
        return select(func.count()).select_from(IncidentRelationship).where(
            IncidentRelationship.owner_user_id == owner, IncidentRelationship.removed_at.is_(None),
            IncidentRelationship.confirmation_state == state,
            or_(IncidentRelationship.source_incident_id == Incident.id,
                IncidentRelationship.target_incident_id == Incident.id),
        ).scalar_subquery()

    query = select(
        Incident, Case.title, Case.case_code, timeline_at.label("timeline_at"),
        evidence.label("evidence"), relationships("confirmed").label("confirmed"),
        relationships("suggested").label("suggested"),
    ).join(Case, (Case.id == Incident.case_id) & (Case.owner_user_id == Incident.owner_user_id)).where(
        Incident.owner_user_id == owner,
    )
    if case_id is not None:
        query = query.where(Incident.case_id == case_id)
    if search and (term := search.strip()):
        query = query.where(or_(
            Incident.title.icontains(term, autoescape=True),
            Case.title.icontains(term, autoescape=True),
            Incident.platform.icontains(term, autoescape=True),
        ))
    if incident_type:
        query = query.where(Incident.incident_type == incident_type)
    if review_status:
        query = query.where(Incident.review_status == review_status)
    if occurred_from:
        query = query.where(timeline_at >= occurred_from)
    if occurred_to:
        query = query.where(timeline_at <= occurred_to)
    direction = timeline_at.desc() if newest_first else timeline_at.asc()
    query = query.order_by(direction, Incident.created_at.desc(), Incident.id)

    limit, offset = pagination.limit, pagination.offset
    rows = (await db.execute(query.offset(offset).limit(limit + 1))).all()
    has_more = len(rows) > limit
    types = await db.scalars(select(Incident.incident_type).where(Incident.owner_user_id == owner)
                             .distinct().order_by(Incident.incident_type))
    return {
        "items": [{
            **fields(row.Incident, INCIDENT_FIELDS),
            "case_title": row.title, "case_code": row.case_code, "timeline_at": row.timeline_at,
            "dated": row.Incident.occurred_at is not None,
            "linked_evidence": row.evidence,
            "relationships": {"confirmed": row.confirmed, "suggested": row.suggested},
        } for row in rows[:limit]],
        "incident_types": list(types),
        "pagination": {"limit": limit, "next_cursor": str(offset + limit) if has_more else None, "has_more": has_more},
    }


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
