"""Authentication transactions and response-safe account details."""

from datetime import datetime, timedelta, timezone
from secrets import token_urlsafe
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import set_rls_user_context
from app.core.errors import ApiError
from app.core.security import access_seconds, hash_password, issue_access_token, refresh_digest, verify_password
from app.models import AuthSession, UserPreference, UserProfile
from app.repositories import auth as repo
from app.schemas.phase_one import Login, PasswordResetConfirm, PasswordResetRequest, Register
from app.services import audit

settings = get_settings()


def now() -> datetime:
    return datetime.now(timezone.utc)


async def profile(db: AsyncSession, user_id: UUID) -> UserProfile:
    result = await db.get(UserProfile, user_id)
    if result is None:
        raise ApiError.missing()
    return result


async def session_payload(db: AsyncSession, user_id: UUID, session_id: UUID) -> dict:
    user = await profile(db, user_id)
    return {
        "user": {"id": user_id, "display_alias": user.display_alias, "avatar_initials": user.avatar_initials},
        "access_token": issue_access_token(user_id, session_id),
        "token_type": "bearer",
        "expires_in": access_seconds(),
    }


async def new_session(db: AsyncSession, user_id: UUID, device_label: str | None):
    token = token_urlsafe(48)
    session_id = uuid4()
    db.add(AuthSession(
        id=session_id, user_id=user_id, token_family_id=session_id,
        refresh_token_hash=refresh_digest(token), device_label=device_label,
        expires_at=now() + timedelta(days=settings.refresh_token_expire_days),
    ))
    await db.flush()
    return await session_payload(db, user_id, session_id), token


async def register(db: AsyncSession, data: Register):
    user_id = uuid4()
    digest = await hash_password(data.password)
    async with db.begin():
        if not await repo.register_account(db, user_id, data.email, digest):
            raise ApiError(409, "CONFLICT", "Registration could not be completed with those details.")
        await set_rls_user_context(db, user_id)
        db.add_all([
            UserProfile(user_id=user_id, display_alias=data.display_alias),
            UserPreference(user_id=user_id, language=data.language),
        ])
        await db.flush()
        result = await new_session(db, user_id, data.device_label)
        await audit.record(db, user_id, "auth.registered", resource_type="user")
        return result


async def login(db: AsyncSession, data: Login):
    async with db.begin():
        account = await repo.login_lookup(db, data.email)
        verified = await verify_password(data.password, account.password_hash if account else None)
        if verified:
            await set_rls_user_context(db, account.id)
            result = await new_session(db, account.id, data.device_label)
            await audit.record(db, account.id, "auth.login", resource_type="auth_session")
            return result
        # Failed attempts are kept for abuse review. An unknown address is recorded without an actor,
        # and neither case stores the address, password or client.
        if account:
            await set_rls_user_context(db, account.id)
        await audit.record(db, account.id if account else None, "auth.login_failed", outcome="denied",
                     resource_type="auth_session", reason="bad_credentials" if account else "unknown_account")
    raise ApiError.unauthorized()


async def request_password_reset(db: AsyncSession, data: PasswordResetRequest) -> str | None:
    """Return a raw token only when the database issued one. Callers must not reveal the difference."""
    token = token_urlsafe(32)
    async with db.begin():
        issued = await repo.issue_reset(
            db, data.email, refresh_digest(token),
            settings.password_reset_ttl_minutes, settings.password_reset_hourly_limit,
        )
    return token if issued else None


async def confirm_password_reset(db: AsyncSession, data: PasswordResetConfirm) -> None:
    # Hash before the lookup so valid and invalid tokens take similar time.
    digest = await hash_password(data.password)
    async with db.begin():
        user_id = await repo.consume_reset(db, refresh_digest(data.token), digest)
    if user_id is None:
        raise ApiError(400, "RESET_LINK_INVALID", "This reset link is invalid, already used or expired. Request a new one.")


async def refresh(db: AsyncSession, old_token: str):
    new_token = token_urlsafe(48)
    async with db.begin():
        rotated = await repo.rotate(db, refresh_digest(old_token), refresh_digest(new_token))
        if rotated:
            await set_rls_user_context(db, rotated.user_id)
            payload = await session_payload(db, rotated.user_id, rotated.session_id)
    # Commit reuse revocation before returning the authentication error.
    if not rotated:
        raise ApiError.unauthorized()
    return payload, new_token
