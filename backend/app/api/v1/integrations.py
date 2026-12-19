"""Owner-scoped status and off switches for optional integrations.

Only integrations that MEDUSA itself operates are listed. Nothing here contacts platforms,
police or any other third party on the user's behalf.
"""

from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import func, or_, select, text, update

from app.api.v1 import analysis
from app.api.v1.dependencies import Current, Db
from app.core.errors import ApiError
from app.models import Case, ConsentReceipt, EvidenceMetadata
from app.schemas.phase_one import Input
from app.services import audit
from app.services.auth import now
from app.services.core import get_case

router = APIRouter(tags=["Integrations"])
EXTERNAL_PURPOSE = "Allow MEDUSA to offer optional external text analysis. Each request still needs a preview and case consent."


class ExternalSwitch(Input):
    enabled: bool


class SyncSwitch(Input):
    """Turn metadata sync off for one case, or for every case when case_id is omitted."""
    case_id: UUID | None = None


def active(owner, scope, *conditions):
    return (ConsentReceipt.user_id == owner, ConsentReceipt.scope == scope, ConsentReceipt.granted.is_(True),
            ConsentReceipt.revoked_at.is_(None), *conditions)


async def revoke(db, owner, scope, *conditions):
    result = await db.execute(update(ConsentReceipt).where(*active(owner, scope, *conditions))
                              .values(revoked_at=now()).returning(ConsentReceipt.id))
    return len(result.all())


@router.get("/integrations")
async def integrations(db: Db, actor: Current):
    owner = actor.user_id
    external = analysis.provider()
    enabled = await analysis.external_opted_in(db, owner)
    consents = (await db.execute(
        select(ConsentReceipt.id, ConsentReceipt.case_id, Case.title, ConsentReceipt.granted_at)
        .outerjoin(Case, (Case.id == ConsentReceipt.case_id) & (Case.owner_user_id == owner))
        .where(*active(owner, "ai_text_analysis", ConsentReceipt.provider_disclosed == "openai"))
        .order_by(ConsentReceipt.granted_at.desc())
    )).all()
    evidence = select(func.count()).select_from(EvidenceMetadata).where(
        EvidenceMetadata.case_id == Case.id, EvidenceMetadata.owner_user_id == owner,
    ).scalar_subquery()
    # Matches require_sync_consent: a case receipt or an account-wide receipt authorizes sync.
    sync_consent = select(func.max(ConsentReceipt.granted_at)).where(
        *active(owner, "metadata_sync", or_(ConsentReceipt.case_id == Case.id, ConsentReceipt.case_id.is_(None))),
    ).scalar_subquery()
    cases = (await db.execute(
        select(Case.id, Case.title, Case.storage_mode, sync_consent.label("granted_at"), evidence.label("synced"))
        .where(Case.owner_user_id == owner).order_by(Case.updated_at.desc(), Case.id)
    )).all()
    return {
        "external_ai": {
            "available": external is not None,
            "provider": external.name if external else None,
            "model": external.version if external else None,
            "enabled": enabled,
            "active_consents": [
                {"id": row.id, "case_id": row.case_id, "case_title": row.title, "granted_at": row.granted_at}
                for row in consents
            ],
        },
        "metadata_sync": {
            "cases": [{
                "case_id": row.id, "case_title": row.title, "storage_mode": row.storage_mode,
                "consent_granted_at": row.granted_at,
                "enabled": row.storage_mode != "device_only" and row.granted_at is not None,
                "synced_references": row.synced,
            } for row in cases],
        },
    }


@router.put("/integrations/external-ai")
async def switch_external(data: ExternalSwitch, db: Db, actor: Current):
    owner = actor.user_id
    # Serialize switches per account so two tabs cannot create duplicate opt-in receipts.
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                     {"key": f"medusa-external-switch:{owner}"})
    revoked = 0
    if data.enabled:
        if analysis.provider() is None:
            raise ApiError(409, "INTEGRATION_UNAVAILABLE", "External analysis is not configured on this server.")
        if not await analysis.external_opted_in(db, owner):
            db.add(ConsentReceipt(
                user_id=owner, case_id=None, scope="ai_text_analysis", purpose=EXTERNAL_PURPOSE,
                provider_disclosed="openai", granted=True, policy_version=analysis.EXTERNAL_POLICY,
            ))
    else:
        # Revoke the opt-in and every case consent for OpenAI, so a pending dispatch check fails too.
        revoked = await revoke(db, owner, "ai_text_analysis", ConsentReceipt.provider_disclosed == "openai")
    await audit.record(db, owner, "integration.external_ai_enabled" if data.enabled else "integration.external_ai_disabled",
                 resource_type="integration", provider="openai", count=revoked)
    await db.commit()
    return {"enabled": data.enabled, "consents_revoked": revoked}


@router.post("/integrations/metadata-sync/disable")
async def disable_sync(data: SyncSwitch, db: Db, actor: Current):
    owner = actor.user_id
    if data.case_id is not None:
        await get_case(db, owner, data.case_id)
        scope = (Case.id == data.case_id,)
        receipts = (ConsentReceipt.case_id == data.case_id,)
    else:
        scope, receipts = (), ()
    updated = await db.execute(update(Case).where(Case.owner_user_id == owner, Case.storage_mode != "device_only", *scope)
                               .values(storage_mode="device_only", updated_at=now()).returning(Case.id))
    cases_updated = len(updated.all())
    revoked = await revoke(db, owner, "metadata_sync", *receipts)
    await audit.record(db, owner, "integration.metadata_sync_disabled",
                 resource_type="case" if data.case_id else "integration", resource_id=data.case_id,
                 all_cases=data.case_id is None, count=cases_updated)
    await db.commit()
    return {"cases_updated": cases_updated, "consents_revoked": revoked}
