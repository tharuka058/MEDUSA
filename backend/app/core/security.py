"""Access tokens, password hashing, and cookie-request protections."""

from datetime import datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID, uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Request
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.errors import ApiError

settings = get_settings()
passwords = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
dummy_hash = passwords.hash(token_urlsafe(32))


async def hash_password(password: str) -> str:
    return await run_in_threadpool(passwords.hash, password)


async def verify_password(password: str, digest: str | None) -> bool:
    try:
        return await run_in_threadpool(passwords.verify, digest or dummy_hash, password) and digest is not None
    except (InvalidHashError, VerificationError):
        return False


def refresh_digest(token: str) -> str:
    return sha256(token.encode()).hexdigest()


def access_seconds() -> int:
    return settings.access_token_expire_minutes * 60


def issue_access_token(user_id: UUID, session_id: UUID) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": str(user_id), "sid": str(session_id), "jti": str(uuid4()),
            "iss": settings.jwt_issuer, "aud": settings.jwt_audience,
            "iat": now, "exp": now + timedelta(seconds=access_seconds()),
        },
        settings.signing_key, algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> tuple[UUID, UUID]:
    try:
        claims = jwt.decode(
            token, settings.verification_key, algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer, audience=settings.jwt_audience,
            options={"require": ["sub", "sid", "jti", "iat", "exp", "iss", "aud"]},
        )
        return UUID(claims["sub"]), UUID(claims["sid"])
    except (jwt.InvalidTokenError, TypeError, ValueError, AttributeError):
        raise ApiError.unauthorized() from None


def protect_cookie_request(request: Request) -> None:
    if request.headers.get("origin") not in settings.allowed_origins or request.headers.get("x-medusa-csrf") != "1":
        raise ApiError(403, "FORBIDDEN", "Request origin could not be verified.")
