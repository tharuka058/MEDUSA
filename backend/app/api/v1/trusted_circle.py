"""Mutual Trusted Circle verification.

Both people must use MEDUSA. One starts a check and says a one-time invite code to the other
outside the app (in person or on a call they trust). The other joins with it. Both apps then show
the same comparison code, and each person confirms that it matches. MEDUSA never contacts anyone.
"""

from datetime import timedelta
from hashlib import sha256
import secrets
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import StringConstraints
from sqlalchemy import delete, or_, select, text

from app.api.v1.dependencies import Current, Db
from app.core.errors import ApiError
from app.models import ContactVerification, TrustedContact
from app.repositories.core import require_owned
from app.schemas.phase_one import Input
from app.services.auth import now

router = APIRouter(prefix="/trusted-contacts/{contact_id}/verification", tags=["Trusted Circle"])

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"  # no 0/O, 1/I/L or U, so codes are easy to read aloud
CODE_LENGTH = 10
LIFETIME = timedelta(minutes=15)
HOURLY_REJECTIONS = 10


class Join(Input):
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=16,
                                           pattern=r"^[A-Za-z0-9 -]+$")]


class Confirm(Input):
    matches: bool


def normalized(code: str) -> str:
    return "".join(char for char in code.upper() if char.isalnum())


def code_hash(code: str) -> str:
    return sha256(normalized(code).encode()).hexdigest()


def comparison_code(row: ContactVerification) -> str:
    """Six digits both apps derive from the same session; a different joiner sees no session at all."""
    seed = sha256(f"{row.id}:{row.initiator_nonce}:{row.responder_nonce}".encode()).digest()
    value = f"{int.from_bytes(seed[:8], 'big') % 1_000_000:06d}"
    return f"{value[:3]} {value[3:]}"


async def own_contact(db, owner, contact_id: UUID, *, lock=False):
    query = select(TrustedContact).where(TrustedContact.owner_user_id == owner, TrustedContact.id == contact_id)
    return await require_owned(db, query.with_for_update() if lock else query)


def sessions_for(contact_id: UUID):
    return or_(ContactVerification.initiator_contact_id == contact_id,
               ContactVerification.responder_contact_id == contact_id)


async def current(db, owner, contact_id: UUID):
    row = await db.scalar(select(ContactVerification).where(
        sessions_for(contact_id),
        or_(ContactVerification.initiator_user_id == owner, ContactVerification.responder_user_id == owner),
    ))
    return row if row is not None and row.expires_at > now() else None


def view(row: ContactVerification | None, owner: UUID, contact: TrustedContact):
    if row is None:
        return {"state": "none", "verification_status": contact.verification_status}
    role: Literal["initiator", "responder"] = "initiator" if row.initiator_user_id == owner else "responder"
    if row.responder_user_id is None:
        state = "waiting_for_join"
    else:
        mine = row.initiator_confirmed_at if role == "initiator" else row.responder_confirmed_at
        state = "waiting_for_other" if mine else "compare"
    return {
        "state": state, "role": role, "expires_at": row.expires_at.isoformat(),
        "comparison_code": comparison_code(row) if row.responder_user_id else None,
        "verification_status": contact.verification_status,
    }


@router.post("", status_code=201)
async def start(contact_id: UUID, db: Db, actor: Current):
    contact = await own_contact(db, actor.user_id, contact_id, lock=True)
    await db.execute(delete(ContactVerification).where(
        sessions_for(contact_id),
        or_(ContactVerification.initiator_user_id == actor.user_id, ContactVerification.responder_user_id == actor.user_id),
    ))
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    created = now()
    row = ContactVerification(initiator_user_id=actor.user_id, initiator_contact_id=contact.id,
                              code_hash=code_hash(code), created_at=created, expires_at=created + LIFETIME)
    db.add(row)
    await db.flush()
    await db.refresh(row)
    result = view(row, actor.user_id, contact)
    await db.commit()
    # The invite code is shown once and stored only as a hash.
    return {**result, "invite_code": f"{code[:5]}-{code[5:]}"}


@router.get("")
async def status(contact_id: UUID, db: Db, actor: Current):
    contact = await own_contact(db, actor.user_id, contact_id)
    return view(await current(db, actor.user_id, contact_id), actor.user_id, contact)


@router.delete("", status_code=204)
async def cancel(contact_id: UUID, db: Db, actor: Current):
    await own_contact(db, actor.user_id, contact_id)
    await db.execute(delete(ContactVerification).where(
        sessions_for(contact_id),
        or_(ContactVerification.initiator_user_id == actor.user_id, ContactVerification.responder_user_id == actor.user_id),
    ))
    await db.commit()
    return Response(status_code=204)


@router.post("/join")
async def join(contact_id: UUID, data: Join, db: Db, actor: Current):
    if len(normalized(data.code)) != CODE_LENGTH:
        raise ApiError(400, "VERIFICATION_CODE_INVALID", "This code is not valid or has expired. Ask for a new one.")
    result = (await db.execute(text("SELECT * FROM medusa_contact_verification_join(:digest, :contact, :limit)"),
                               {"digest": code_hash(data.code), "contact": contact_id, "limit": HOURLY_REJECTIONS})).one()
    if result.outcome != "ok":
        await db.commit()  # keep the rejection count
        if result.outcome == "rate_limited":
            raise ApiError(429, "RATE_LIMITED", "Too many codes were tried. Wait an hour and try again.")
        if result.outcome == "contact_missing":
            raise ApiError.missing()
        raise ApiError(400, "VERIFICATION_CODE_INVALID", "This code is not valid or has expired. Ask for a new one.")
    contact = await own_contact(db, actor.user_id, contact_id)
    row = await db.scalar(select(ContactVerification).where(ContactVerification.id == result.verification_id))
    response = view(row, actor.user_id, contact)
    await db.commit()
    return response


@router.post("/confirm")
async def confirm(contact_id: UUID, data: Confirm, db: Db, actor: Current):
    await own_contact(db, actor.user_id, contact_id)
    row = await current(db, actor.user_id, contact_id)
    if row is None or row.responder_user_id is None:
        raise ApiError(409, "VERIFICATION_NOT_READY", "There is no check waiting for your confirmation.")
    outcome = await db.scalar(text("SELECT medusa_contact_verification_confirm(:id, :matches)"),
                              {"id": row.id, "matches": data.matches})
    await db.commit()
    if outcome == "missing":
        raise ApiError(409, "VERIFICATION_NOT_READY", "There is no check waiting for your confirmation.")
    return {"result": outcome}


@router.post("/reset")
async def reset(contact_id: UUID, db: Db, actor: Current):
    contact = await own_contact(db, actor.user_id, contact_id, lock=True)
    await db.execute(delete(ContactVerification).where(
        sessions_for(contact_id),
        or_(ContactVerification.initiator_user_id == actor.user_id, ContactVerification.responder_user_id == actor.user_id),
    ))
    contact.verification_status = "pending"
    contact.updated_at = now()
    await db.commit()
    return {"verification_status": "pending"}
