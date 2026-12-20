"""Versioned routes for user settings, cases, incidents, and consent."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query, Response
from pydantic import AwareDatetime
from sqlalchemy import select

from app.api.v1.auth import clear_cookie
from app.api.v1.dependencies import Current, Db, Page
from app.core.errors import ApiError
from app.core.security import verify_password
from app.models import Case, ConsentReceipt, Incident, User, UserPreference
from app.repositories.core import owned_cases, owned_incidents, page
from app.schemas import phase_one as schema
from app.services import audit
from app.services import core as service
from app.services.auth import profile

router = APIRouter()


async def preferences(db, user_id):
    result = await db.get(UserPreference, user_id)
    if result is None:
        raise ApiError.missing()
    return result


@router.get("/users/me", tags=["Users"])
async def me(db: Db, actor: Current):
    return {
        "id": actor.user_id,
        "profile": service.fields(await profile(db, actor.user_id), service.PROFILE_FIELDS),
        "preferences": service.fields(await preferences(db, actor.user_id), service.PREFERENCE_FIELDS),
    }


@router.patch("/users/me/profile", tags=["Users"])
async def update_profile(data: schema.ProfilePatch, db: Db, actor: Current):
    row = await profile(db, actor.user_id)
    service.apply_patch(row, data)
    await db.commit()
    return service.fields(row, service.PROFILE_FIELDS)


@router.get("/users/me/preferences", tags=["Users"])
async def get_preferences(db: Db, actor: Current):
    return service.fields(await preferences(db, actor.user_id), service.PREFERENCE_FIELDS)


@router.patch("/users/me/preferences", tags=["Users"])
async def update_preferences(data: schema.PreferencesPatch, db: Db, actor: Current):
    row = await preferences(db, actor.user_id)
    service.apply_patch(row, data)
    await db.commit()
    return service.fields(row, service.PREFERENCE_FIELDS)


@router.delete("/users/me", status_code=204, tags=["Users"])
async def delete_account(data: schema.DeleteAccount, db: Db, actor: Current):
    user = await db.get(User, actor.user_id)
    if user is None or not await verify_password(data.password, user.password_hash):
        raise ApiError.unauthorized()
    # Deleting the account sets this row's actor to NULL, leaving an anonymous "an account was deleted".
    await audit.record(db, actor.user_id, "account.deleted", resource_type="user")
    await db.flush()
    await db.delete(user)
    await db.commit()
    response = Response(status_code=204)
    clear_cookie(response)
    return response


@router.get("/cases", tags=["Cases"])
async def cases(db: Db, actor: Current, pagination: Page, status: schema.CaseStatus | None = None):
    query = owned_cases(actor.user_id)
    if status:
        query = query.where(Case.status == status)
    return await page(db, query.order_by(Case.updated_at.desc(), Case.id),
                      pagination.limit, pagination.offset, lambda row: service.fields(row, service.CASE_FIELDS))


@router.post("/cases", status_code=201, tags=["Cases"])
async def create_case(data: schema.CaseCreate, db: Db, actor: Current):
    row = await service.create_case(db, actor.user_id, data)
    await db.commit()
    return service.fields(row, service.CASE_FIELDS)


@router.get("/cases/{case_id}", tags=["Cases"])
async def get_case(case_id: UUID, db: Db, actor: Current):
    return await service.case_details(db, actor.user_id, await service.get_case(db, actor.user_id, case_id))


@router.patch("/cases/{case_id}", tags=["Cases"])
async def update_case(case_id: UUID, data: schema.CasePatch, db: Db, actor: Current):
    row = await service.get_case(db, actor.user_id, case_id)
    service.apply_patch(row, data)
    await db.commit()
    return service.fields(row, service.CASE_FIELDS)


@router.delete("/cases/{case_id}", status_code=204, tags=["Cases"])
async def delete_case(case_id: UUID, data: schema.ConfirmCaseDelete, db: Db, actor: Current):
    await db.delete(await service.get_case(db, actor.user_id, case_id))
    await audit.record(db, actor.user_id, "case.deleted", resource_type="case", resource_id=case_id)
    await db.commit()
    return Response(status_code=204)


@router.get("/cases/{case_id}/incidents", tags=["Incidents"])
async def incidents(case_id: UUID, db: Db, actor: Current, pagination: Page):
    await service.get_case(db, actor.user_id, case_id)
    query = owned_incidents(actor.user_id, case_id).order_by(Incident.occurred_at.desc().nulls_last(), Incident.id)
    return await page(db, query, pagination.limit, pagination.offset, lambda row: service.fields(row, service.INCIDENT_FIELDS))


@router.get("/incidents", tags=["Incidents"])
async def incident_log(
    db: Db, actor: Current, pagination: Page,
    case_id: UUID | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    incident_type: Annotated[str | None, Query(pattern=r"^[a-z][a-z0-9_-]{0,47}$")] = None,
    review_status: schema.ReviewStatus | None = None,
    occurred_from: AwareDatetime | None = None,
    occurred_to: AwareDatetime | None = None,
    order: Literal["newest", "oldest"] = "newest",
):
    """Owner-scoped chronological incident log across cases."""
    if occurred_from and occurred_to and occurred_from > occurred_to:
        raise ApiError(400, "VALIDATION_ERROR", "Check the information you entered.")
    if case_id is not None:
        await service.get_case(db, actor.user_id, case_id)
    return await service.incident_log(
        db, actor.user_id, pagination,
        case_id=case_id, search=search, incident_type=incident_type, review_status=review_status,
        occurred_from=occurred_from, occurred_to=occurred_to, newest_first=order == "newest",
    )


@router.post("/incidents/quick-record", status_code=201, tags=["Incidents"])
async def quick_record(data: schema.QuickIncidentCreate, db: Db, actor: Current):
    owner = actor.user_id
    if data.case_id is None:
        case = await service.create_case(db, owner, schema.CaseCreate(title=data.title))
    else:
        case = await service.get_case(db, owner, data.case_id)
    incident_data = schema.IncidentCreate(**data.model_dump(exclude={"case_id"}))
    incident = await service.create_incident(db, owner, case.id, incident_data)
    await db.commit()
    return {"case": service.fields(case, service.CASE_FIELDS),
            "incident": service.fields(incident, service.INCIDENT_FIELDS)}


@router.post("/cases/{case_id}/incidents", status_code=201, tags=["Incidents"])
async def create_incident(case_id: UUID, data: schema.IncidentCreate, db: Db, actor: Current):
    row = await service.create_incident(db, actor.user_id, case_id, data)
    await db.commit()
    return service.fields(row, service.INCIDENT_FIELDS)


@router.get("/cases/{case_id}/incidents/{incident_id}", tags=["Incidents"])
async def get_incident(case_id: UUID, incident_id: UUID, db: Db, actor: Current):
    row = await service.get_incident(db, actor.user_id, case_id, incident_id)
    return service.fields(row, service.INCIDENT_FIELDS)


@router.patch("/cases/{case_id}/incidents/{incident_id}", tags=["Incidents"])
async def update_incident(case_id: UUID, incident_id: UUID, data: schema.IncidentPatch, db: Db, actor: Current):
    row = await service.get_incident(db, actor.user_id, case_id, incident_id)
    service.apply_patch(row, data)
    await db.commit()
    return service.fields(row, service.INCIDENT_FIELDS)


@router.delete("/cases/{case_id}/incidents/{incident_id}", status_code=204, tags=["Incidents"])
async def delete_incident(case_id: UUID, incident_id: UUID, db: Db, actor: Current):
    await db.delete(await service.get_incident(db, actor.user_id, case_id, incident_id))
    await audit.record(db, actor.user_id, "incident.deleted", resource_type="incident", resource_id=incident_id)
    await db.commit()
    return Response(status_code=204)


@router.get("/consent", tags=["Consent"])
async def consent_list(db: Db, actor: Current, pagination: Page):
    query = select(ConsentReceipt).where(ConsentReceipt.user_id == actor.user_id).order_by(
        ConsentReceipt.granted_at.desc(), ConsentReceipt.id,
    )
    return await page(db, query, pagination.limit, pagination.offset, lambda row: service.fields(row, service.CONSENT_FIELDS))


@router.post("/consent", status_code=201, tags=["Consent"])
async def create_consent(data: schema.ConsentCreate, db: Db, actor: Current):
    row = await service.create_consent(db, actor.user_id, data)
    if row.granted:
        await audit.record(db, actor.user_id, "consent.granted", resource_type="consent_receipt", resource_id=row.id,
                     scope=row.scope, all_cases=row.case_id is None)
    await db.commit()
    return service.fields(row, service.CONSENT_FIELDS)


@router.post("/consent/{receipt_id}/revoke", tags=["Consent"])
async def revoke_consent(receipt_id: UUID, db: Db, actor: Current):
    row = await service.revoke_consent(db, actor.user_id, receipt_id)
    await audit.record(db, actor.user_id, "consent.revoked", resource_type="consent_receipt", resource_id=row.id,
                 scope=row.scope, all_cases=row.case_id is None)
    await db.commit()
    return service.fields(row, service.CONSENT_FIELDS)
