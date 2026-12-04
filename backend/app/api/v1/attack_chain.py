"""Case graph, deterministic analysis, and user-controlled review APIs."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import Field, model_validator
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError

from app.api.v1.dependencies import Current, Db
from app.core.errors import ApiError
from app.models import DigitalEntity, IncidentRelationship
from app.repositories.core import require_owned
from app.schemas.phase_one import Input
from app.services import attack_chain as service
from app.services.auth import now
from app.services.core import get_case, get_incident

from medusa_ai.attack_chain import attack_chain

router = APIRouter(prefix="/cases/{case_id}", tags=["Attack chain"])


class EntityCreate(Input):
    incident_id: UUID
    entity_type: Literal["handle", "account_id", "phone", "email", "url"]
    identifier: str = Field(min_length=1, max_length=512)
    platform: str | None = Field(default=None, max_length=64)


class ManualRelationship(Input):
    source_incident_id: UUID
    target_incident_id: UUID
    explanation: str = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def validate_link(self):
        if self.source_incident_id == self.target_incident_id or not self.explanation.strip():
            raise ValueError("Choose two different incidents and enter a description")
        return self


class RelationshipReview(Input):
    confirmation_state: Literal["confirmed", "rejected"] | None = None
    explanation: str | None = Field(default=None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def validate_review(self):
        if not self.confirmation_state and not self.explanation:
            raise ValueError("Select a review state or enter a description")
        if self.explanation is not None and not self.explanation.strip():
            raise ValueError("Enter a description")
        return self


class ConcernReview(Input):
    status: Literal["confirmed", "corrected", "dismissed"]
    correction: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_correction(self):
        if self.status == "corrected" and not (self.correction or "").strip():
            raise ValueError("Describe the correction")
        if self.status != "corrected" and self.correction is not None:
            raise ValueError("Only corrections include a note")
        return self


class AlertReview(Input):
    status: Literal["reviewed", "acknowledged", "dismissed"]


@router.get("/graph")
async def graph(case_id: UUID, db: Db, actor: Current):
    case = await get_case(db, actor.user_id, case_id)
    rows = await service.records(db, actor.user_id, case_id)
    return service.graph_view(case, rows)


@router.get("/attack-chain")
async def latest(case_id: UUID, db: Db, actor: Current):
    view = await graph(case_id, db, actor)
    return {**view["analysis"], "concerns": view["concerns"]}


@router.post("/attack-chain")
async def run(case_id: UUID, db: Db, actor: Current):
    owner = actor.user_id
    case = await service.case_lock(db, owner, case_id)
    loaded = None

    async def loader():
        nonlocal loaded
        loaded = await service.records(db, owner, case_id, lock=True)
        return service.make_snapshot(loaded, owner, case_id)

    try:
        result = await attack_chain(loader, owner=str(owner), case_id=str(case_id))
    except PermissionError:
        raise ApiError.missing() from None
    except TimeoutError:
        # Keep the last successful snapshot and leave manual review available.
        raise ApiError(503, "ANALYSIS_UNAVAILABLE", "Analysis timed out. The existing graph is still available.") from None
    except ValueError:
        raise ApiError(422, "ANALYSIS_REJECTED", "Analysis could not validate the supporting records.") from None
    old = {item["id"]: item for item in case.chain_snapshot.get("concerns", [])}
    preserved = ("review_status", "alert_status", "correction", "reviewed_at", "alert_reviewed_at")
    for concern in result["concerns"]:
        if concern["id"] in old:
            concern.update({key: old[concern["id"]][key] for key in preserved if key in old[concern["id"]]})
    inserted = 0
    available = max(0, 1500 - len(loaded[-1]))
    for edge in result["relationships"][:available]:
        first, second = UUID(edge["source_incident_id"]), UUID(edge["target_incident_id"])
        db.add(IncidentRelationship(case_id=case_id, owner_user_id=owner,
            source_incident_id=first, target_incident_id=second, dedupe_key=service.pair_digest(first, second),
            relationship_type=edge["relationship_type"], explanation=edge["explanation"],
            provenance_source="rule_engine", confirmation_state="suggested",
            supporting_records=edge["supporting_records"], rule_version=result["rule_version"],
            workflow_version=result["workflow_version"],
        ))
        inserted += 1
    snapshot = {
        "ran_at": now().isoformat(), "added_relationships": inserted,
        "rule_version": result["rule_version"], "workflow_version": result["workflow_version"],
        "limited": result["limited"] or inserted < len(result["relationships"]), "concerns": result["concerns"],
    }
    case.chain_snapshot = snapshot
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "CONFLICT", "Case records changed during analysis. Try again.") from None
    return snapshot


@router.get("/entities")
async def entities(case_id: UUID, db: Db, actor: Current):
    await get_case(db, actor.user_id, case_id)
    rows = await service.bounded(db, service.scoped(DigitalEntity, actor.user_id, case_id).order_by(DigitalEntity.id), 1000)
    return {"items": [service.entity_view(row) for row in rows]}


@router.post("/entities", status_code=201)
async def create_entity(case_id: UUID, data: EntityCreate, db: Db, actor: Current):
    await service.case_lock(db, actor.user_id, case_id)
    row = await service.create_entity(db, actor.user_id, case_id, data)
    await db.commit()
    return service.entity_view(row)


@router.delete("/entities/{entity_id}", status_code=204)
async def delete_entity(case_id: UUID, entity_id: UUID, db: Db, actor: Current):
    await service.case_lock(db, actor.user_id, case_id)
    row = await require_owned(db, service.scoped(DigitalEntity, actor.user_id, case_id).where(DigitalEntity.id == entity_id))
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)


@router.get("/relationships")
async def relationships(case_id: UUID, db: Db, actor: Current):
    return {"items": (await graph(case_id, db, actor))["relationships"]}


@router.post("/relationships", status_code=201)
async def manual(case_id: UUID, data: ManualRelationship, db: Db, actor: Current):
    owner = actor.user_id
    await service.case_lock(db, owner, case_id)
    first, second = data.source_incident_id, data.target_incident_id
    await get_incident(db, owner, case_id, first)
    await get_incident(db, owner, case_id, second)
    existing = await db.scalar(service.scoped(IncidentRelationship, owner, case_id).where(or_(
        and_(IncidentRelationship.source_incident_id == first, IncidentRelationship.target_incident_id == second),
        and_(IncidentRelationship.source_incident_id == second, IncidentRelationship.target_incident_id == first),
    )).where(IncidentRelationship.removed_at.is_(None)).limit(1))
    if existing:
        raise ApiError(409, "CONFLICT", "Review the existing relationship for these incidents.")
    tombstone = await db.scalar(service.scoped(IncidentRelationship, owner, case_id).where(
        IncidentRelationship.dedupe_key == service.pair_digest(first, second),
        IncidentRelationship.removed_at.is_not(None),
    ))
    if tombstone:
        # An explicit manual connection may restore the same pair, unlike an automatic rerun.
        row = tombstone
        row.removed_at = None
        row.rule_version = None
        row.workflow_version = None
        row.provenance_source = "user_created"
        row.relationship_type = "explicit_user_confirmed"
        row.confirmation_state = "confirmed"
        row.explanation = data.explanation.strip()
        row.supporting_records = {"incident_ids": [str(first), str(second)]}
        row.reviewed_at = row.updated_at = now()
    else:
        row = IncidentRelationship(
            case_id=case_id, owner_user_id=owner, source_incident_id=first, target_incident_id=second,
            dedupe_key=service.pair_digest(first, second), relationship_type="explicit_user_confirmed",
            provenance_source="user_created", confirmation_state="confirmed", explanation=data.explanation.strip(),
            reviewed_at=now(), supporting_records={"incident_ids": [str(first), str(second)]},
        )
        db.add(row)
    await db.commit()
    return service.relationship_view(row)


async def edge_for_change(db, owner, case_id, relationship_id):
    await service.case_lock(db, owner, case_id)
    return await require_owned(db, service.scoped(IncidentRelationship, owner, case_id).where(
        IncidentRelationship.id == relationship_id, IncidentRelationship.removed_at.is_(None),
    ))


@router.patch("/relationships/{relationship_id}")
async def review_relationship(case_id: UUID, relationship_id: UUID, data: RelationshipReview, db: Db, actor: Current):
    row = await edge_for_change(db, actor.user_id, case_id, relationship_id)
    if data.confirmation_state:
        row.confirmation_state = data.confirmation_state
        row.reviewed_at = now()
    if data.explanation:
        row.explanation = data.explanation.strip()
        row.reviewed_at = now()
    row.updated_at = now()
    await db.commit()
    return service.relationship_view(row)


@router.delete("/relationships/{relationship_id}", status_code=204)
async def remove_relationship(case_id: UUID, relationship_id: UUID, db: Db, actor: Current):
    row = await edge_for_change(db, actor.user_id, case_id, relationship_id)
    row.removed_at = now()
    await db.commit()
    return Response(status_code=204)


@router.get("/concerns")
async def concerns(case_id: UUID, db: Db, actor: Current):
    return {"items": (await graph(case_id, db, actor))["concerns"]}


def alert_view(concern):
    return {"id": concern["id"], "title": "A safety suggestion is available",
            "status": concern["alert_status"]}


@router.get("/safety-alerts")
async def alerts(case_id: UUID, db: Db, actor: Current):
    entries = (await graph(case_id, db, actor))["concerns"]
    return {"items": [alert_view(entry) for entry in entries if entry["review_status"] != "dismissed"]}


async def update_concern(db, owner, case_id, concern_id, changes):
    case = await service.case_lock(db, owner, case_id)
    rows = await service.records(db, owner, case_id)
    active = service.graph_view(case, rows)["concerns"]
    if not any(entry["id"] == concern_id for entry in active):
        raise ApiError.missing()
    revised = [{**row, **changes} if row["id"] == concern_id else row for row in case.chain_snapshot["concerns"]]
    case.chain_snapshot = {**case.chain_snapshot, "concerns": revised}
    await db.commit()
    return next(row for row in revised if row["id"] == concern_id)


@router.patch("/concerns/{concern_id}")
async def review_concern(case_id: UUID, concern_id: str, data: ConcernReview, db: Db, actor: Current):
    return await update_concern(db, actor.user_id, case_id, concern_id, {
        "review_status": data.status, "correction": data.correction, "reviewed_at": now().isoformat(),
    })


@router.patch("/safety-alerts/{alert_id}")
async def review_alert(case_id: UUID, alert_id: str, data: AlertReview, db: Db, actor: Current):
    row = await update_concern(db, actor.user_id, case_id, alert_id, {
        "alert_status": data.status, "alert_reviewed_at": now().isoformat(),
    })
    return alert_view(row)
