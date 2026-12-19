"""Versioned case evidence metadata and incident relationships."""

from hmac import compare_digest
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response
from sqlalchemy import delete, or_, select

from app.api.v1.dependencies import Current, Db, Page
from app.models import EvidenceMetadata, IncidentEvidenceLink
from app.repositories.core import page
from app.repositories.evidence import owned_evidence, owned_links
from app.schemas.evidence import EvidenceCreate, EvidenceDigest
from app.services import audit
from app.services import evidence as service
from app.services.core import fields, get_case, get_incident

router = APIRouter(prefix="/cases/{case_id}", tags=["Evidence"])


@router.get("/evidence")
async def list_evidence(
    case_id: UUID, db: Db, actor: Current, pagination: Page,
    modality: Literal["image", "message", "document", "audio", "web_capture"] | None = None,
    search: Annotated[str | None, Query(max_length=64)] = None,
):
    await get_case(db, actor.user_id, case_id)
    query = owned_evidence(actor.user_id, case_id)
    if modality:
        query = query.where(EvidenceMetadata.modality == modality)
    if search:
        query = query.where(or_(
            EvidenceMetadata.evidence_code.icontains(search, autoescape=True),
            EvidenceMetadata.sha256_hash.icontains(search, autoescape=True),
        ))
    return await page(db, query.order_by(EvidenceMetadata.created_at.desc(), EvidenceMetadata.id),
                      pagination.limit, pagination.offset, lambda row: fields(row, service.FIELDS))


@router.post("/evidence", status_code=201)
async def create_evidence(case_id: UUID, data: EvidenceCreate, db: Db, actor: Current):
    row = await service.create_evidence(db, actor.user_id, case_id, data)
    await db.commit()
    return fields(row, service.FIELDS)


@router.get("/evidence/{evidence_id}")
async def get_evidence(case_id: UUID, evidence_id: UUID, db: Db, actor: Current):
    row = await service.get_evidence(db, actor.user_id, case_id, evidence_id)
    links = await db.scalars(owned_links(actor.user_id, case_id).where(IncidentEvidenceLink.evidence_id == evidence_id))
    return {**fields(row, service.FIELDS), "incident_ids": [link.incident_id for link in links]}


@router.post("/evidence/{evidence_id}/verify")
async def verify_evidence(case_id: UUID, evidence_id: UUID, data: EvidenceDigest, db: Db, actor: Current):
    row = await service.get_evidence(db, actor.user_id, case_id, evidence_id)
    return {"matches": compare_digest(row.sha256_hash.lower(), data.sha256_hash)}


@router.delete("/evidence/{evidence_id}", status_code=204)
async def delete_evidence(case_id: UUID, evidence_id: UUID, db: Db, actor: Current):
    await db.delete(await service.get_evidence(db, actor.user_id, case_id, evidence_id))
    await audit.record(db, actor.user_id, "evidence.deleted", resource_type="evidence", resource_id=evidence_id)
    await db.commit()
    return Response(status_code=204)


@router.get("/incidents/{incident_id}/evidence")
async def list_incident_evidence(case_id: UUID, incident_id: UUID, db: Db, actor: Current, pagination: Page):
    await get_incident(db, actor.user_id, case_id, incident_id)
    links = select(IncidentEvidenceLink.evidence_id).where(
        IncidentEvidenceLink.owner_user_id == actor.user_id, IncidentEvidenceLink.case_id == case_id,
        IncidentEvidenceLink.incident_id == incident_id,
    )
    query = owned_evidence(actor.user_id, case_id).where(EvidenceMetadata.id.in_(links))
    return await page(db, query.order_by(EvidenceMetadata.created_at.desc(), EvidenceMetadata.id),
                      pagination.limit, pagination.offset, lambda row: fields(row, service.FIELDS))


@router.post("/incidents/{incident_id}/evidence/{evidence_id}", status_code=204)
async def attach(case_id: UUID, incident_id: UUID, evidence_id: UUID, db: Db, actor: Current):
    await service.attach(db, actor.user_id, case_id, incident_id, evidence_id)
    await db.commit()
    return Response(status_code=204)


@router.delete("/incidents/{incident_id}/evidence/{evidence_id}", status_code=204)
async def detach(case_id: UUID, incident_id: UUID, evidence_id: UUID, db: Db, actor: Current):
    await get_incident(db, actor.user_id, case_id, incident_id)
    await service.get_evidence(db, actor.user_id, case_id, evidence_id)
    await db.execute(delete(IncidentEvidenceLink).where(
        IncidentEvidenceLink.owner_user_id == actor.user_id, IncidentEvidenceLink.case_id == case_id,
        IncidentEvidenceLink.incident_id == incident_id, IncidentEvidenceLink.evidence_id == evidence_id,
    ))
    await db.commit()
    return Response(status_code=204)
