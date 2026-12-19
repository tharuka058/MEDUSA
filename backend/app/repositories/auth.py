"""Persistence for authentication and restricted database entry points."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuthSession, User


async def register_account(db: AsyncSession, user_id: UUID, email: str, digest: str) -> bool:
    return bool(await db.scalar(
        text("SELECT public.medusa_register(:id, :email, :digest)"),
        {"id": user_id, "email": email, "digest": digest},
    ))


async def login_lookup(db: AsyncSession, email: str):
    result = await db.execute(text("SELECT * FROM public.medusa_login_lookup(:email)"), {"email": email})
    return result.one_or_none()


async def rotate(db: AsyncSession, old_digest: str, new_digest: str):
    result = await db.execute(
        text("SELECT * FROM public.medusa_rotate_refresh(:old, :new)"),
        {"old": old_digest, "new": new_digest},
    )
    return result.one_or_none()


async def issue_reset(db: AsyncSession, email: str, digest: str, ttl_minutes: int, hourly_limit: int) -> bool:
    return bool(await db.scalar(
        text("SELECT public.medusa_password_reset_issue(:email, :digest, :ttl, :cap)"),
        {"email": email, "digest": digest, "ttl": ttl_minutes, "cap": hourly_limit},
    ))


async def consume_reset(db: AsyncSession, digest: str, password_hash: str) -> UUID | None:
    return await db.scalar(
        text("SELECT public.medusa_password_reset_consume(:digest, :hash)"),
        {"digest": digest, "hash": password_hash},
    )


def active_sessions(user_id: UUID, now: datetime):
    return select(AuthSession).where(
        AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None), AuthSession.expires_at > now,
    )


async def current_session(db: AsyncSession, user_id: UUID, session_id: UUID, now: datetime):
    return await db.scalar(
        active_sessions(user_id, now).join(User, User.id == AuthSession.user_id)
        .where(AuthSession.id == session_id, User.is_active.is_(True))
    )


async def revoke(db: AsyncSession, session_id: UUID, reason: str) -> bool:
    return bool(await db.scalar(
        text("SELECT public.medusa_revoke_session(:session, :reason)"),
        {"session": session_id, "reason": reason},
    ))
