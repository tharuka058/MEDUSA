"""Owner-scoped report manifests, recovery plans, and locally encrypted contact channels."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import AwareDatetime, Field, StringConstraints
from sqlalchemy import select

from medusa_ai.dossier import TEMPLATES, digest, prepare_dossier
from app.api.v1.dependencies import Current, Db, Page
from app.core.errors import ApiError
from app.models import AIAnalysisRun, EvidenceMetadata, Incident, IncidentRelationship, Report, TrustedContact
from app.repositories.core import page, require_owned
from app.schemas.phase_one import Input
from app.services import audit
from app.services.attack_chain import case_lock, confirmed_categories, scoped
from app.services.auth import now
from app.services.core import fields, get_case
from app.services.resource_directory import directory

router = APIRouter(tags=["Reporting and recovery"])
reports = "/cases/{case_id}/reports"
SHA256 = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Template = Literal["social_harassment", "impersonation", "threats", "blackmail", "private_disclosure", "general"]
REPORT_FIELDS = ("id", "case_id", "destination_type", "status", "selected_incident_ids",
                 "selected_evidence_ids", "limitations_acknowledged", "manifest_sha256", "created_at", "exported_at", "draft_options")
CONTACT_FIELDS = ("id", "alias", "contact_channel_ciphertext", "share_scope", "verification_status", "created_at", "updated_at")


class ReportSelection(Input):
    template: Template = "general"
    incident_ids: list[UUID] = Field(min_length=1, max_length=50)
    evidence_ids: list[UUID] = Field(default_factory=list, max_length=50)
    include_titles: bool = False
    include_findings: bool = False
    include_relationships: bool = False


class Review(Input):
    snapshot_digest: SHA256
    limitations_acknowledged: Literal[True]


class Export(Review):
    manifest_sha256: SHA256


class Checklist(Input):
    password: bool = False
    sessions: bool = False
    two_factor: bool = False
    privacy: bool = False
    preserve: bool = False
    block_report: bool = False


class RecoveryPlan(Input):
    checklist: Checklist = Field(default_factory=Checklist)
    next_step: str = Field(default="", max_length=500)
    reminder_at: AwareDatetime | None = None


class RecoveryDraft(Input):
    baseline: SHA256
    checklist: Checklist
    next_step: str = Field(max_length=500)


class ShareScope(Input):
    case_summary: bool = False


class ContactInput(Input):
    alias: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    contact_channel_ciphertext: Annotated[str, StringConstraints(
        pattern=r"^(?:|v1\.[A-Za-z0-9+/=]{24,60}\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/=]{24,1024})$"
    )] = ""
    share_scope: ShareScope = Field(default_factory=ShareScope)


def scoped_view(row):
    return {"id": str(row.id), "owner": str(row.owner_user_id), "case_id": str(row.case_id)}


def iso(value: datetime | None):
    return value.isoformat() if value is not None else None


async def selected(db, model, owner, case_id, ids, *, stale=False):
    if len(set(ids)) != len(ids):
        raise ApiError(400, "VALIDATION_ERROR", "Select each record only once.")
    query = scoped(model, owner, case_id).where(model.id.in_(ids)).order_by(model.id).with_for_update(read=True)
    rows = (await db.scalars(query)).all()
    if len(rows) != len(ids):
        if stale:
            raise ApiError(409, "STALE_SELECTION", "A selected record is unavailable. Update the selections before reviewing or exporting.")
        raise ApiError.missing()
    return sorted(rows, key=lambda row: str(row.id))


async def set_selection(db, report, owner, case_id, data):
    await selected(db, Incident, owner, case_id, data.incident_ids)
    await selected(db, EvidenceMetadata, owner, case_id, data.evidence_ids)
    report.destination_type = data.template
    report.selected_incident_ids = data.incident_ids
    report.selected_evidence_ids = data.evidence_ids
    report.draft_options = data.model_dump(include={"include_titles", "include_findings", "include_relationships"})
    report.status = "draft"
    report.limitations_acknowledged = False
    report.reviewed_digest = report.manifest_sha256 = report.exported_at = None


async def get_report(db, owner, case_id, report_id, *, lock=False):
    query = scoped(Report, owner, case_id).where(Report.id == report_id)
    return await require_owned(db, query.with_for_update() if lock else query)


async def draft_for(db, owner, case_id, report):
    if report.destination_type not in TEMPLATES or not report.selected_incident_ids:
        raise ApiError(409, "STALE_SELECTION", "Choose a template and incident selection for this report.")

    async def load():
        case = await get_case(db, owner, case_id)
        incidents = await selected(db, Incident, owner, case_id, report.selected_incident_ids, stale=True)
        evidence = await selected(db, EvidenceMetadata, owner, case_id, report.selected_evidence_ids, stale=True)
        data = {
            "case_id": str(case.id), "owner": str(case.owner_user_id), "case_title": case.title,
            "template": report.destination_type, "include_titles": report.draft_options.get("include_titles", False),
            "incidents": [{**scoped_view(row), "title": row.title, "type": row.incident_type,
                           "occurred_at": iso(row.occurred_at), "timestamp_source": row.timestamp_source} for row in incidents],
            "evidence": [{**scoped_view(row), "code": row.evidence_code, "sha256": row.sha256_hash,
                          "captured_at": iso(row.captured_at), "modality": row.modality} for row in evidence],
            "findings": [], "relationships": [],
        }
        ids = report.selected_incident_ids
        if report.draft_options.get("include_findings"):
            query = scoped(AIAnalysisRun, owner, case_id).where(
                AIAnalysisRun.incident_id.in_(ids), AIAnalysisRun.workflow_name == "harassment_detection",
                AIAnalysisRun.status == "completed",
            ).order_by(AIAnalysisRun.id).limit(201)
            runs = (await db.scalars(query)).all()
            if len(runs) > 200:
                raise ApiError(413, "PAYLOAD_TOO_LARGE", "Select fewer incidents for this dossier.")
            for run in runs:
                labels = confirmed_categories(run)
                if labels:
                    data["findings"].append({**scoped_view(run), "incident_id": str(run.incident_id), "categories": labels})
        if report.draft_options.get("include_relationships"):
            query = scoped(IncidentRelationship, owner, case_id).where(
                IncidentRelationship.source_incident_id.in_(ids), IncidentRelationship.target_incident_id.in_(ids),
                IncidentRelationship.confirmation_state == "confirmed", IncidentRelationship.removed_at.is_(None),
            ).order_by(IncidentRelationship.id).limit(201)
            data["relationships"] = [
                {**scoped_view(row), "source_incident_id": str(row.source_incident_id),
                 "target_incident_id": str(row.target_incident_id), "type": row.relationship_type,
                 "reviewed_at": iso(row.reviewed_at)}
                for row in await db.scalars(query)
            ]
        if any(len(data[key]) > 200 for key in ("findings", "relationships")):
            raise ApiError(413, "PAYLOAD_TOO_LARGE", "Select fewer incidents for this dossier.")
        return data

    try:
        return await prepare_dossier(load, owner=str(owner), case_id=str(case_id))
    except TimeoutError:
        raise ApiError(503, "DRAFT_UNAVAILABLE", "Draft preparation timed out. Try again.") from None


@router.get(reports)
async def list_reports(case_id: UUID, db: Db, actor: Current, pagination: Page):
    await get_case(db, actor.user_id, case_id)
    return await page(db, scoped(Report, actor.user_id, case_id).order_by(Report.created_at.desc(), Report.id),
                      pagination.limit, pagination.offset, lambda row: fields(row, REPORT_FIELDS))


@router.post(reports, status_code=201)
async def create_report(case_id: UUID, data: ReportSelection, db: Db, actor: Current):
    await get_case(db, actor.user_id, case_id)
    report = Report(case_id=case_id, owner_user_id=actor.user_id)
    await set_selection(db, report, actor.user_id, case_id, data)
    db.add(report)
    await db.commit()
    return fields(report, REPORT_FIELDS)


@router.get(reports + "/{report_id}")
async def report_detail(case_id: UUID, report_id: UUID, db: Db, actor: Current):
    return fields(await get_report(db, actor.user_id, case_id, report_id), REPORT_FIELDS)


@router.patch(reports + "/{report_id}")
async def update_report(case_id: UUID, report_id: UUID, data: ReportSelection, db: Db, actor: Current):
    report = await get_report(db, actor.user_id, case_id, report_id, lock=True)
    await set_selection(db, report, actor.user_id, case_id, data)
    await db.commit()
    return fields(report, REPORT_FIELDS)


@router.delete(reports + "/{report_id}", status_code=204)
async def remove_report(case_id: UUID, report_id: UUID, db: Db, actor: Current):
    await db.delete(await get_report(db, actor.user_id, case_id, report_id, lock=True))
    await audit.record(db, actor.user_id, "report.deleted", resource_type="report", resource_id=report_id)
    await db.commit()
    return Response(status_code=204)


@router.get(reports + "/{report_id}/draft")
async def report_draft(case_id: UUID, report_id: UUID, db: Db, actor: Current):
    report = await get_report(db, actor.user_id, case_id, report_id)
    draft = await draft_for(db, actor.user_id, case_id, report)
    return {"draft": draft, "snapshot_digest": digest(draft)}


async def verify_snapshot(db, owner, case_id, report, expected):
    if digest(await draft_for(db, owner, case_id, report)) != expected:
        raise ApiError(409, "STALE_SELECTION", "The case records changed. Generate and review a fresh preview.")


@router.post(reports + "/{report_id}/review")
async def review_report(case_id: UUID, report_id: UUID, data: Review, db: Db, actor: Current):
    report = await get_report(db, actor.user_id, case_id, report_id, lock=True)
    await verify_snapshot(db, actor.user_id, case_id, report, data.snapshot_digest)
    report.reviewed_digest = data.snapshot_digest
    report.limitations_acknowledged = True
    report.status = "user_reviewed"
    # Update only review columns. The database also validates stored selection arrays on update.
    await db.commit()
    return fields(report, REPORT_FIELDS)


@router.post(reports + "/{report_id}/export")
async def record_export(case_id: UUID, report_id: UUID, data: Export, db: Db, actor: Current):
    report = await get_report(db, actor.user_id, case_id, report_id, lock=True)
    if report.status not in {"user_reviewed", "exported"} or report.reviewed_digest != data.snapshot_digest:
        raise ApiError(409, "REVIEW_REQUIRED", "Review the current preview before exporting.")
    await verify_snapshot(db, actor.user_id, case_id, report, data.snapshot_digest)
    report.manifest_sha256 = data.manifest_sha256
    report.exported_at = now()
    report.status = "exported"
    await audit.record(db, actor.user_id, "report.exported", resource_type="report", resource_id=report_id)
    await db.commit()
    return fields(report, REPORT_FIELDS)


@router.get("/resources")
async def resource_directory(kind: Literal["support", "reporting", "law", "platform"] | None = None,
                             language: Literal["en", "si", "ta"] = "en"):
    return {"items": [entry for entry in directory(language) if kind is None or entry["kind"] == kind]}


@router.get("/cases/{case_id}/recovery")
async def recovery(case_id: UUID, db: Db, actor: Current):
    return RecoveryPlan.model_validate((await get_case(db, actor.user_id, case_id)).recovery_plan)


@router.patch("/cases/{case_id}/recovery")
async def update_recovery(case_id: UUID, data: RecoveryPlan, db: Db, actor: Current):
    case = await case_lock(db, actor.user_id, case_id)
    case.recovery_plan = data.model_dump(mode="json")
    await db.commit()
    return data


def recovery_snapshot(case):
    plan = RecoveryPlan.model_validate(case.recovery_plan).model_dump(mode="json")
    return {"baseline": digest(plan), "plan": plan}


@router.get("/cases/{case_id}/recovery-draft")
async def recovery_draft(case_id: UUID, db: Db, actor: Current):
    return recovery_snapshot(await get_case(db, actor.user_id, case_id))


@router.patch("/cases/{case_id}/recovery-draft")
async def sync_recovery_draft(case_id: UUID, data: RecoveryDraft, db: Db, actor: Current):
    case = await case_lock(db, actor.user_id, case_id)
    current = recovery_snapshot(case)
    desired = {**current["plan"], **data.model_dump(mode="json", exclude={"baseline"})}
    if desired == current["plan"]:
        return current
    if data.baseline != current["baseline"]:
        raise ApiError(409, "RECOVERY_CONFLICT", "This plan changed on the server. Review the current plan before syncing.")
    case.recovery_plan = desired
    await db.commit()
    return recovery_snapshot(case)


def contacts(owner):
    return select(TrustedContact).where(TrustedContact.owner_user_id == owner)


@router.get("/trusted-contacts")
async def list_contacts(db: Db, actor: Current, pagination: Page):
    return await page(db, contacts(actor.user_id).order_by(TrustedContact.created_at, TrustedContact.id),
                      pagination.limit, pagination.offset, lambda row: fields(row, CONTACT_FIELDS))


@router.post("/trusted-contacts", status_code=201)
async def add_contact(data: ContactInput, db: Db, actor: Current):
    row = TrustedContact(owner_user_id=actor.user_id, **data.model_dump())
    db.add(row)
    await db.flush()
    await audit.record(db, actor.user_id, "trusted_contact.added", resource_type="trusted_contact", resource_id=row.id)
    await db.commit()
    return fields(row, CONTACT_FIELDS)


@router.patch("/trusted-contacts/{contact_id}")
async def edit_contact(contact_id: UUID, data: ContactInput, db: Db, actor: Current):
    row = await require_owned(db, contacts(actor.user_id).where(TrustedContact.id == contact_id).with_for_update())
    # A new contact channel may belong to someone else (for example, a taken-over number): verify again.
    if data.contact_channel_ciphertext != row.contact_channel_ciphertext:
        row.verification_status = "pending"
    for key, value in data.model_dump().items():
        setattr(row, key, value)
    row.updated_at = now()
    await db.commit()
    return fields(row, CONTACT_FIELDS)


@router.delete("/trusted-contacts/{contact_id}", status_code=204)
async def remove_contact(contact_id: UUID, db: Db, actor: Current):
    await db.delete(await require_owned(db, contacts(actor.user_id).where(TrustedContact.id == contact_id)))
    await audit.record(db, actor.user_id, "trusted_contact.removed", resource_type="trusted_contact", resource_id=contact_id)
    await db.commit()
    return Response(status_code=204)
