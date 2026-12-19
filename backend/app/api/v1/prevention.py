"""Owner-scoped prevention data and a server-scored learning curriculum."""

from collections import defaultdict
from typing import Annotated, Literal
from urllib.parse import parse_qsl
from uuid import UUID, uuid4

from fastapi import APIRouter, Response
from pydantic import Field, HttpUrl, StringConstraints, field_validator
from sqlalchemy import func, select

from app.api.v1.dependencies import Current, Db
from app.core.errors import ApiError
from app.models import AIAnalysisRun, Case, EvidenceMetadata, Incident, IncidentRelationship, UserPreference
from app.repositories.core import require_owned
from app.schemas.phase_one import Input
from app.services.academy import LESSONS, VERSION, lesson
from app.services.attack_chain import case_lock, confirmed_categories, scoped
from app.services.auth import now
from app.services.core import get_case
from app.services.privacy_guides import AUDIT, GUIDES
from app.services.public_library import pack

router = APIRouter(tags=["Prevention and academy"])
AuditState = Literal["reviewed", "concern", "done"]
Language = Literal["en", "si", "ta"]
Identifier = Literal["email", "phone", "address", "identification", "handle", "location", "metadata"]


class Audit(Input):
    actions: dict[str, AuditState] = Field(max_length=len(AUDIT))

    @field_validator("actions")
    @classmethod
    def supported_actions(cls, actions):
        if not set(actions) <= AUDIT.keys():
            raise ValueError("Unknown audit action")
        return actions


class Assessment(Input):
    counts: dict[Identifier, Annotated[int, Field(strict=True, ge=0, le=100)]] = Field(max_length=7)
    approved: Literal[True]


class Quiz(Input):
    answers: list[Annotated[int, Field(strict=True, ge=0, le=2)]] = Field(min_length=2, max_length=2)


class Exposure(Input):
    url: HttpUrl
    location_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    reporting_status: Literal["not_reported", "request_sent", "follow_up"] = "not_reported"
    removal_status: Literal["unknown", "still_visible", "reported_removed"] = "unknown"
    evidence_id: UUID | None = None
    approved: Literal[True]

    @field_validator("url")
    @classmethod
    def no_credentials(cls, url):
        sensitive = {"token", "key", "api_key", "access_token", "auth", "signature", "session", "sessionid", "password"}
        if url.username is not None or url.password is not None or any(
            name.casefold() in sensitive for name, _ in parse_qsl(url.query or "", keep_blank_values=True)
        ):
            raise ValueError("Remove credentials from the URL")
        return url


async def prefs(db, actor, *, lock=False):
    query = select(UserPreference).where(UserPreference.user_id == actor.user_id)
    return await require_owned(db, query.with_for_update() if lock else query)


@router.get("/prevention/audit")
async def get_audit(db: Db, actor: Current):
    row = await prefs(db, actor)
    return {"actions": row.privacy_audit.get("actions", {}), "checklist": AUDIT,
            "guides": [{"platform": platform, "source_url": url, "instructions": instructions, "verified_on": "2026-12-05"}
                       for platform, url, instructions in GUIDES]}


@router.patch("/prevention/audit")
async def save_audit(data: Audit, db: Db, actor: Current):
    row = await prefs(db, actor, lock=True)
    row.privacy_audit = {**row.privacy_audit, "actions": data.actions}
    await db.commit()
    return {"actions": data.actions}


@router.get("/prevention/assessment")
async def get_assessment(db: Db, actor: Current):
    return {"counts": (await prefs(db, actor)).privacy_audit.get("counts", {})}


@router.patch("/prevention/assessment")
async def save_assessment(data: Assessment, db: Db, actor: Current):
    row = await prefs(db, actor, lock=True)
    row.privacy_audit = {**row.privacy_audit, "counts": data.counts}
    await db.commit()
    return {"counts": data.counts}


@router.get("/academy/public-lessons")
async def public_lessons(language: Language = "en"):
    return {"version": VERSION, "items": [lesson(key, language) for key in LESSONS]}


@router.get("/public-library")
async def public_library(language: Language = "en"):
    """One language of public lessons and the legal directory, for the opt-in offline library.

    Like every API response it is sent no-store. The browser keeps a copy only when the user saves
    the library, in Cache Storage under a same-origin key that the service worker serves.
    """
    return pack(language)


@router.get("/academy/lessons")
async def lessons(_actor: Current, language: Language = "en"):
    return await public_lessons(language)


@router.get("/academy/progress")
async def progress(db: Db, actor: Current):
    return {"items": (await prefs(db, actor)).academy_progress}


@router.post("/academy/lessons/{slug}/quiz")
async def score_quiz(slug: str, data: Quiz, db: Db, actor: Current, language: Language = "en"):
    if slug not in LESSONS:
        raise ApiError.missing()
    questions = lesson(slug, language, reveal=True)["questions"]
    results = [{"correct": selected == question["answer"], "explanation": question["explanation"]}
               for selected, question in zip(data.answers, questions, strict=True)]
    score = sum(row["correct"] for row in results)
    row = await prefs(db, actor, lock=True)
    previous = row.academy_progress.get(slug, {})
    same_version = previous.get("version") == VERSION
    complete = score == len(results) or (same_version and previous.get("completed", False))
    summary = {"completed": complete, "best_score": max(score, previous.get("best_score", 0) if same_version else 0),
               "version": VERSION}
    row.academy_progress = {**row.academy_progress, slug: summary}
    await db.commit()
    return {"score": score, "results": results, "progress": summary}


base = "/cases/{case_id}/exposure"


@router.get(base)
async def exposure_records(case_id: UUID, db: Db, actor: Current):
    case = await get_case(db, actor.user_id, case_id)
    references = [UUID(item["evidence_id"]) for item in case.exposure_records.values() if item.get("evidence_id")]
    evidence = await db.scalars(scoped(EvidenceMetadata, actor.user_id, case_id)
                                .where(EvidenceMetadata.id.in_(references)).with_only_columns(EvidenceMetadata.id))
    available = set(map(str, evidence))
    return {"items": [{"id": key, **item, "evidence_available": item.get("evidence_id") in available}
                      for key, item in sorted(case.exposure_records.items(), key=lambda pair: pair[1]["updated_at"], reverse=True)]}


async def write_exposure(db, actor, case, key, data):
    if data.evidence_id is not None:
        await require_owned(db, scoped(EvidenceMetadata, actor.user_id, case.id)
                            .where(EvidenceMetadata.id == data.evidence_id).with_for_update(read=True))
    row = {**data.model_dump(mode="json", exclude={"approved"}), "updated_at": now().isoformat()}
    case.exposure_records = {**case.exposure_records, key: row}
    await db.commit()
    return {"id": key, **row, "evidence_available": data.evidence_id is not None}


@router.post(base, status_code=201)
async def add_exposure(case_id: UUID, data: Exposure, db: Db, actor: Current):
    case = await case_lock(db, actor.user_id, case_id)
    if len(case.exposure_records) >= 100:
        raise ApiError(409, "LIMIT_REACHED", "Each case can track up to 100 reported locations.")
    return await write_exposure(db, actor, case, str(uuid4()), data)


@router.patch(base + "/{record_id}")
async def edit_exposure(case_id: UUID, record_id: UUID, data: Exposure, db: Db, actor: Current):
    case = await case_lock(db, actor.user_id, case_id)
    key = str(record_id)
    if key not in case.exposure_records:
        raise ApiError.missing()
    return await write_exposure(db, actor, case, key, data)


@router.delete(base + "/{record_id}", status_code=204)
async def remove_exposure(case_id: UUID, record_id: UUID, db: Db, actor: Current):
    case = await case_lock(db, actor.user_id, case_id)
    key = str(record_id)
    if key not in case.exposure_records:
        raise ApiError.missing()
    case.exposure_records = {identifier: value for identifier, value in case.exposure_records.items() if identifier != key}
    await db.commit()
    return Response(status_code=204)


@router.get("/dashboard")
async def dashboard(db: Db, actor: Current):
    owner = actor.user_id
    preferences = await prefs(db, actor)
    async def count(model, *conditions):
        return await db.scalar(select(func.count()).select_from(model).where(model.owner_user_id == owner, *conditions))

    cases = (await db.execute(select(Case.id, Case.recovery_plan, Case.chain_snapshot).where(Case.owner_user_id == owner))).all()
    incident_ids = defaultdict(set)
    for incident_id, case_id in await db.execute(select(Incident.id, Incident.case_id).where(Incident.owner_user_id == owner)):
        incident_ids[case_id].add(str(incident_id))
    reviewed = await db.scalars(select(AIAnalysisRun).where(
        AIAnalysisRun.owner_user_id == owner, AIAnalysisRun.status == "completed",
        AIAnalysisRun.review_json["status"].astext == "reviewed"))
    return {
        "cases": len(cases), "incidents": await count(Incident),
        "evidence_metadata": await count(EvidenceMetadata),
        "reviewed_findings": sum(len(confirmed_categories(run)) for run in reviewed),
        "pending_relationships": await count(IncidentRelationship, IncidentRelationship.confirmation_state == "suggested",
                                             IncidentRelationship.removed_at.is_(None)),
        "observed_concerns": sum(
            set(concern["incident_ids"]) <= incident_ids[case_id]
            for case_id, _, snapshot in cases for concern in snapshot.get("concerns", [])
        ),
        "recovery_actions": sum(sum(value is True for value in plan.get("checklist", {}).values()) for _, plan, _ in cases),
        "privacy_actions": sum(state == "done" for state in preferences.privacy_audit.get("actions", {}).values()),
        "privacy_total": len(AUDIT),
        "academy_completed": sum(item.get("version") == VERSION and item.get("completed", False)
                                 for slug, item in preferences.academy_progress.items() if slug in LESSONS),
        "academy_total": len(LESSONS),
    }
