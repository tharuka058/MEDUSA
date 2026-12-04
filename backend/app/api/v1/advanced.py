"""Consent-gated previews and metadata-only case reviews."""

import asyncio
from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4

import jwt
from fastapi import APIRouter, Request, Response
from pydantic import Field, HttpUrl, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from medusa_ai.advanced import LABELS, analyze_advanced
from medusa_ai.image_screening import InvalidImage, MAX_BYTES, MODEL_VERSION, ModelUnavailable, image_inference, ready_files
from app.api.v1.dependencies import Current, Db
from app.core.config import get_settings
from app.core.errors import ApiError
from app.models import AIAnalysisRun, ConsentReceipt
from app.repositories.core import require_owned
from app.schemas.phase_one import Input
from app.services.attack_chain import scoped
from app.services.auth import now
from app.services.core import get_case, get_incident

router = APIRouter(tags=["Advanced detection"])
base = "/cases/{case_id}/advanced-detection"
settings = get_settings()
audience = f"{settings.jwt_audience}:advanced-review"
issuer = f"{settings.jwt_issuer}:advanced-review"
slots = asyncio.Semaphore(2)
ShortText = Annotated[str, StringConstraints(max_length=160)]
Description = Annotated[str, StringConstraints(max_length=500)]
Language = Literal["en", "si", "ta", "singlish", "tanglish", "mixed"]


class Approval(Input):
    consent_receipt_id: UUID
    approved: Literal[True]


class Profile(Approval):
    username: ShortText = ""
    reference_username: ShortText = ""
    display_name: ShortText = ""
    reference_display_name: ShortText = ""
    description: Description = ""
    reference_description: Description = ""
    request_text: Description = ""
    profile_url: HttpUrl | None = None
    reports_copied_image: bool = False
    reports_impersonation: bool = False
    reports_repeated_contact: bool = False
    similar_image: bool = False


class Message(Input):
    speaker: Literal["A", "B"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Conversation(Approval):
    messages: list[Message] = Field(min_length=2, max_length=32)
    language: Language = "mixed"


class Decision(Input):
    category: ShortText
    status: Literal["accepted", "edited", "rejected"]
    replacement_category: ShortText | None = None


class Review(Input):
    review_token: str = Field(min_length=40, max_length=5000)
    incident_id: UUID
    decisions: list[Decision] = Field(min_length=1, max_length=8)


def provider(workflow):
    return "medusa_cpu_image" if workflow == "image_screening" else "medusa_pattern_rules"


async def consent(db, owner, case_id, receipt, workflow, *, lock=False):
    await get_case(db, owner, case_id)
    scope = "ai_image_screening" if workflow == "image_screening" else "ai_text_analysis"
    query = select(ConsentReceipt.id).where(
        ConsentReceipt.id == receipt, ConsentReceipt.user_id == owner, ConsentReceipt.case_id == case_id,
        ConsentReceipt.provider_disclosed == provider(workflow), ConsentReceipt.scope == scope,
        ConsentReceipt.granted.is_(True), ConsentReceipt.revoked_at.is_(None), ConsentReceipt.granted_at <= now(),
    )
    if lock:
        query = query.with_for_update(read=True)
    if not await db.scalar(query):
        raise ApiError(403, "CONSENT_REQUIRED", "Active case-specific approval is required.")


async def preview(workflow, data, owner, case_id, receipt, language="mixed"):
    try:
        findings = await analyze_advanced(workflow, data, image_inference=image_inference)
    except InvalidImage:
        raise ApiError(400, "VALIDATION_ERROR", "Use a still PNG or JPEG from 64 pixels per side up to 12 megapixels.") from None
    except (TimeoutError, ModelUnavailable):
        raise ApiError(503, "ANALYSIS_UNAVAILABLE", "The requested analysis is temporarily unavailable.") from None
    version = MODEL_VERSION if workflow == "image_screening" else "advanced-rules-v1"
    token = jwt.encode({
        "sub": str(owner), "case": str(case_id), "receipt": str(receipt), "workflow": workflow,
        "categories": [row["category"] for row in findings], "version": version, "language": language,
        "jti": str(uuid4()), "exp": now() + timedelta(minutes=15), "aud": audience, "iss": issuer,
    }, settings.signing_key, algorithm=settings.jwt_algorithm)
    return {"workflow": workflow, "model_version": version, "provider": provider(workflow),
            "findings": [{**row, "explanation": LABELS[workflow][row["category"]]} for row in findings],
            "review_token": token}


@router.get("/advanced-detection/image-model")
async def image_model(_actor: Current):
    return {"files_available": ready_files(), "model_version": MODEL_VERSION, "processor": "MEDUSA backend CPU"}


@router.post(base + "/profile")
async def assess_profile(case_id: UUID, data: Profile, db: Db, actor: Current):
    await consent(db, actor.user_id, case_id, data.consent_receipt_id, "profile_assessment")
    return await preview("profile_assessment", data.model_dump(exclude={"profile_url"}), actor.user_id, case_id,
                         data.consent_receipt_id)


@router.post(base + "/conversation")
async def assess_conversation(case_id: UUID, data: Conversation, db: Db, actor: Current):
    await consent(db, actor.user_id, case_id, data.consent_receipt_id, "conversation_patterns")
    return await preview("conversation_patterns", data.model_dump(), actor.user_id, case_id, data.consent_receipt_id,
                         data.language)


@router.post(base + "/image")
async def assess_image(case_id: UUID, consent_receipt_id: UUID, approved: Literal["yes"],
                       request: Request, db: Db, actor: Current):
    await consent(db, actor.user_id, case_id, consent_receipt_id, "image_screening")
    if not ready_files():
        raise ApiError(503, "MODEL_UNAVAILABLE", "Image screening weights are unavailable on this MEDUSA server.")
    if request.headers.get("content-type") not in {"image/png", "image/jpeg"}:
        raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Use PNG or JPEG.")
    if slots.locked():
        raise ApiError(429, "RATE_LIMITED", "Image screening is busy. Try again shortly.")
    async with slots:
        raw = bytearray()
        try:
            async with asyncio.timeout(10):
                async for chunk in request.stream():
                    if len(raw) + len(chunk) > MAX_BYTES:
                        raise ApiError(413, "PAYLOAD_TOO_LARGE", "Image must be 5 MiB or smaller.")
                    raw.extend(chunk)
            await consent(db, actor.user_id, case_id, consent_receipt_id, "image_screening", lock=True)
            return await preview("image_screening", {"image": bytes(raw)}, actor.user_id, case_id, consent_receipt_id)
        except TimeoutError:
            raise ApiError(408, "UPLOAD_TIMEOUT", "The image transfer timed out.") from None
        finally:
            raw[:] = b""


@router.post(base + "/reviews", status_code=201)
async def save_review(case_id: UUID, data: Review, db: Db, actor: Current):
    owner = actor.user_id
    try:
        claims = jwt.decode(data.review_token, settings.verification_key, algorithms=[settings.jwt_algorithm],
                            audience=audience, issuer=issuer)
    except jwt.InvalidTokenError:
        raise ApiError(400, "VALIDATION_ERROR", "This preview expired or could not be verified.") from None
    if (claims["case"], claims["sub"]) != (str(case_id), str(owner)):
        raise ApiError.missing()
    workflow, receipt = claims["workflow"], UUID(claims["receipt"])
    decisions = [row.model_dump() for row in data.decisions]
    if len(decisions) != len(claims["categories"]) or {row.category for row in data.decisions} != set(claims["categories"]) or any(
        (row.status == "edited" and (row.replacement_category not in LABELS[workflow] or row.replacement_category == row.category))
        or (row.status != "edited" and row.replacement_category is not None) for row in data.decisions
    ):
        raise ApiError(400, "VALIDATION_ERROR", "Review each finding and use one of the listed correction categories.")
    await consent(db, owner, case_id, receipt, workflow, lock=True)
    await get_incident(db, owner, case_id, data.incident_id)
    run = AIAnalysisRun(id=UUID(claims["jti"]), case_id=case_id, owner_user_id=owner,
                        incident_id=data.incident_id, consent_receipt_id=receipt, status="completed",
                        workflow_name=workflow, input_language=claims["language"] if claims["language"] in {"en", "si", "ta"} else "mixed",
                        model_provider=provider(workflow), model_version=claims["version"], completed_at=now(),
                        findings_json={"categories": claims["categories"], "language": claims["language"]},
                        review_json={"status": "reviewed", "decisions": decisions})
    db.add(run)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "CONFLICT", "The review was already saved or its case records changed.") from None
    return {"id": run.id, "workflow": workflow, "review": run.review_json}


@router.delete(base + "/reviews/{review_id}", status_code=204)
async def delete_review(case_id: UUID, review_id: UUID, db: Db, actor: Current):
    row = await require_owned(db, scoped(AIAnalysisRun, actor.user_id, case_id).where(
        AIAnalysisRun.id == review_id, AIAnalysisRun.workflow_name.in_(tuple(LABELS))))
    await db.delete(row)
    await db.commit()
    return Response(status_code=204)
