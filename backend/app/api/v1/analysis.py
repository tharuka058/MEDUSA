"""Consent-bound, bounded execution of the harassment analysis graph."""

import asyncio
from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field, model_validator
from sqlalchemy import func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import aliased

from medusa_ai.providers import OpenAIClassifier
from medusa_ai.rules import EXPLANATIONS, RULE_VERSION
from medusa_ai.text import Excerpt, fingerprint, minimize
from medusa_ai.workflow import analyze

from app.api.v1.dependencies import Current, Db, Page
from app.core import rate_limit
from app.core.config import get_settings
from app.core.database import set_rls_user_context
from app.core.errors import ApiError
from app.models import AIAnalysisRun, ConsentReceipt
from app.repositories.core import page, require_owned
from app.schemas.phase_one import Input
from app.services import audit
from app.services.auth import now
from app.services.core import get_case, get_incident

router = APIRouter(tags=["Harassment analysis"])
base = "/cases/{case_id}/ai-runs"
settings = get_settings()
slots = asyncio.Semaphore(4)
QUICK_CHECK_POLICY = "quick-check-v1"


class RunRequest(Excerpt):
    workflow_name: Literal["harassment_detection"] = "harassment_detection"
    provider: Literal["local_rules", "openai"] = "local_rules"
    consent_receipt_id: UUID
    preview_digest: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    incident_id: UUID | None = None


class QuickCheckRequest(Excerpt):
    consent_receipt_id: UUID
    provider: Literal["local_rules"] = "local_rules"


class Decision(Input):
    category: str = Field(max_length=40)
    status: Literal["accepted", "edited", "rejected"]
    replacement_category: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def validate_decision(self):
        if self.category not in EXPLANATIONS or (
            self.status == "edited" and (self.replacement_category not in EXPLANATIONS
                                         or self.replacement_category == self.category)
        ) or (self.status != "edited" and self.replacement_category is not None):
            raise ValueError("Select a supported finding and correction")
        return self


class Review(Input):
    decisions: list[Decision] = Field(min_length=1, max_length=8)


def provider():
    key = settings.openai_api_key.get_secret_value()
    if settings.ai_external_enabled and key and not key.startswith("your-") and settings.ai_openai_model:
        return OpenAIClassifier(key, settings.ai_openai_model)
    return None


def payload(run, live=None):
    return {
        "run_id": run.id, "case_id": run.case_id, "incident_id": run.incident_id,
        "status": run.status, "created_at": run.created_at,
        "completed_at": run.completed_at, "model_provider": run.model_provider,
        "model_version": run.model_version, "error_code": run.error_code,
        "findings": live if live is not None else run.findings_json,
        "review": run.review_json, "validator_passed": bool(run.findings_json),
    }


def owned(owner, case_id):
    return select(AIAnalysisRun).where(
        AIAnalysisRun.owner_user_id == owner, AIAnalysisRun.case_id == case_id,
        AIAnalysisRun.workflow_name == "harassment_detection",
    )


async def load_run(db, owner, case_id, run_id, lock=False):
    query = owned(owner, case_id).where(AIAnalysisRun.id == run_id)
    if lock:
        query = query.with_for_update()
    return await require_owned(db, query.execution_options(populate_existing=True))


async def active_consent(db, owner, case_id, data, *, lock=False):
    scope = or_(ConsentReceipt.case_id == case_id, ConsentReceipt.case_id.is_(None))
    if data.provider == "openai":
        # External dispatch also needs the account-level opt-in, re-checked at every consent check.
        scope = (ConsentReceipt.case_id == case_id) & opt_in(owner).exists()
    query = select(ConsentReceipt.id).where(
        ConsentReceipt.id == data.consent_receipt_id, ConsentReceipt.user_id == owner,
        scope, ConsentReceipt.scope == "ai_text_analysis", ConsentReceipt.provider_disclosed == data.provider,
        ConsentReceipt.granted.is_(True), ConsentReceipt.revoked_at.is_(None), ConsentReceipt.granted_at <= now(),
    )
    if case_id is None:
        query = query.where(ConsentReceipt.policy_version == QUICK_CHECK_POLICY)
    else:
        query = query.where(ConsentReceipt.policy_version != QUICK_CHECK_POLICY)
    if lock:
        query = query.with_for_update(read=True)
    return bool(await db.scalar(query))


EXTERNAL_POLICY = "external-ai-v1"


def opt_in(owner):
    """The account-level opt-in is an active, case-less OpenAI receipt under the integration policy."""
    receipt = aliased(ConsentReceipt)
    return select(receipt.id).where(
        receipt.user_id == owner, receipt.case_id.is_(None), receipt.scope == "ai_text_analysis",
        receipt.provider_disclosed == "openai", receipt.policy_version == EXTERNAL_POLICY,
        receipt.granted.is_(True), receipt.revoked_at.is_(None), receipt.granted_at <= now(),
    )


async def external_opted_in(db, owner) -> bool:
    return bool(await db.scalar(select(opt_in(owner).exists())))


def opt_in_required():
    return ApiError(403, "EXTERNAL_AI_DISABLED",
                    "External analysis is turned off for your account. Turn it on in Integrations, or use local rules.")


@router.get("/analysis/providers")
async def analysis_providers(db: Db, actor: Current):
    external = provider()
    return {
        "external": {"name": external.name, "model": external.version} if external else None,
        "external_enabled": await external_opted_in(db, actor.user_id),
    }


@router.post("/analysis/quick-check")
async def quick_check(data: QuickCheckRequest, db: Db, actor: Current):
    owner = actor.user_id
    await rate_limit.enforce("analysis.quick_check", str(owner), 15)
    if not await active_consent(db, owner, None, data, lock=True):
        raise ApiError(403, "CONSENT_REQUIRED", "Approve the message check first.")
    if slots.locked():
        raise ApiError(429, "RATE_LIMITED", "Analysis is busy. Try again shortly.")
    async with slots:
        try:
            return await analyze(data)
        except TimeoutError:
            raise ApiError(503, "ANALYSIS_UNAVAILABLE", "The check took too long. Try again.") from None


@router.post(base + "/preview")
async def preview(case_id: UUID, data: Excerpt, db: Db, actor: Current):
    await get_case(db, actor.user_id, case_id)
    external = provider()
    if external is None:
        raise ApiError(503, "AI_PROVIDER_UNAVAILABLE", "External analysis is unavailable. Local rules are available.")
    if not await external_opted_in(db, actor.user_id):
        raise opt_in_required()
    excerpt = minimize(data.approved_excerpt)
    return {"provider": external.name, "model": external.version,
            "purpose": "Classify possible harassment cues in the reviewed text",
            "minimized_excerpt": excerpt, "preview_digest": fingerprint(excerpt)}


@router.get(base)
async def list_runs(case_id: UUID, db: Db, actor: Current, pagination: Page):
    await get_case(db, actor.user_id, case_id)
    return await page(db, owned(actor.user_id, case_id).order_by(AIAnalysisRun.created_at.desc(), AIAnalysisRun.id),
                      pagination.limit, pagination.offset, payload)


@router.post(base)
async def start_run(case_id: UUID, data: RunRequest, db: Db, actor: Current):
    owner = actor.user_id
    await get_case(db, owner, case_id)
    if data.incident_id is not None:
        await get_incident(db, owner, case_id, data.incident_id)
    external = provider() if data.provider == "openai" else None
    if data.provider == "openai":
        if external is None:
            raise ApiError(503, "AI_PROVIDER_UNAVAILABLE", "External analysis is unavailable. Local rules are available.")
        if not await external_opted_in(db, owner):
            raise opt_in_required()
        if data.preview_digest != fingerprint(minimize(data.approved_excerpt)):
            raise ApiError(400, "VALIDATION_ERROR", "Preview and approve the exact minimized excerpt before sending.")
    if slots.locked():
        raise ApiError(429, "RATE_LIMITED", "Analysis is busy. Try again shortly.")

    async with slots:
        return await execute(db, owner, case_id, data, external)


async def execute(db, owner, case_id, data, external):
    if external:
        # Serialize quota admission per account even if the API has multiple workers.
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                         {"key": f"medusa-external-analysis:{owner}"})
        usage = await db.scalar(select(func.count()).select_from(AIAnalysisRun).where(
            AIAnalysisRun.owner_user_id == owner, AIAnalysisRun.model_provider == "openai",
            AIAnalysisRun.created_at >= now() - timedelta(days=1),
        ))
        if usage >= 25:
            raise ApiError(429, "RATE_LIMITED", "External analysis limit reached. Local rules are available.")
    if not await active_consent(db, owner, case_id, data, lock=True):
        raise ApiError(403, "CONSENT_REQUIRED", "Active matching analysis consent is required.")
    run = AIAnalysisRun(
        case_id=case_id, owner_user_id=owner, consent_receipt_id=data.consent_receipt_id,
        incident_id=data.incident_id,
        workflow_name=data.workflow_name, input_language=data.input_language if data.input_language in {"en", "si", "ta"} else "mixed",
        status="running", model_provider=data.provider, model_version=external.version if external else RULE_VERSION,
    )
    db.add(run)
    if external:
        await db.flush()
        await audit.record(db, owner, "ai.external_analysis_requested", resource_type="ai_analysis_run",
                     resource_id=run.id, provider="openai")
    await db.commit()
    run_id = run.id
    started = now()

    async def dispatch_allowed():
        await set_rls_user_context(db, owner)
        current = await load_run(db, owner, case_id, run_id)
        return current.status == "running" and await active_consent(db, owner, case_id, data, lock=True)

    try:
        result = await analyze(data, provider=external, allow_external=dispatch_allowed if external else None)
        await set_rls_user_context(db, owner)
        run = await load_run(db, owner, case_id, run_id, lock=True)
        if run.status != "running":
            await db.commit()
            return payload(run)
        if not await active_consent(db, owner, case_id, data, lock=True):
            run.status, run.error_code = "cancelled", "CONSENT_REQUIRED"
        else:
            run.status = "completed"
            run.findings_json = {
                **result, "findings": [
                    {key: value for key, value in item.items() if key != "quote"} for item in result["findings"]
                ],
            }
        run.duration_ms = int((now() - started).total_seconds() * 1000)
        run.completed_at = now()
        await db.commit()
        return payload(run, live=result if run.status == "completed" else None)
    except (TimeoutError, IntegrityError):
        await db.rollback()
        await set_rls_user_context(db, owner)
        run = await load_run(db, owner, case_id, run_id, lock=True)
        if run.status == "running":
            run.status, run.error_code, run.completed_at = "failed", "ANALYSIS_UNAVAILABLE", now()
        await db.commit()
        return payload(run)


@router.get(base + "/{run_id}")
async def get_run(case_id: UUID, run_id: UUID, db: Db, actor: Current):
    return payload(await load_run(db, actor.user_id, case_id, run_id))


@router.post(base + "/{run_id}/cancel")
async def cancel(case_id: UUID, run_id: UUID, db: Db, actor: Current):
    run = await load_run(db, actor.user_id, case_id, run_id, lock=True)
    if run.status == "completed":
        raise ApiError(409, "CONFLICT", "This analysis is already complete.")
    if run.status in {"running", "queued"}:
        run.status, run.completed_at = "cancelled", now()
    await db.commit()
    return payload(run)


@router.patch(base + "/{run_id}/review")
async def review(case_id: UUID, run_id: UUID, data: Review, db: Db, actor: Current):
    run = await load_run(db, actor.user_id, case_id, run_id, lock=True)
    if run.status != "completed":
        raise ApiError(409, "CONFLICT", "Only completed analyses can be reviewed.")
    expected = {item["category"] for item in run.findings_json.get("findings", []) if "category" in item}
    submitted = {item.category for item in data.decisions}
    if submitted != expected or len(data.decisions) != len(expected):
        raise ApiError(400, "VALIDATION_ERROR", "Provide one decision for each suggested finding.")
    run.review_json = {"status": "reviewed", "decisions": [item.model_dump() for item in data.decisions],
                       "reviewed_at": now().isoformat()}
    await db.commit()
    return payload(run)
