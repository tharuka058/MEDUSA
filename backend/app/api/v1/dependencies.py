"""Request authentication and shared pagination parameters."""

from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session, set_rls_user_context
from app.core.errors import ApiError
from app.core.security import decode_access_token
from app.models import AuthSession
from app.repositories.auth import current_session
from app.services.auth import now

Db = Annotated[AsyncSession, Depends(get_db_session)]


@dataclass(frozen=True)
class Actor:
    user_id: UUID
    session: AuthSession


async def authenticate(request: Request, db: Db) -> Actor:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token or len(token) > 4096:
        raise ApiError.unauthorized()
    user_id, session_id = decode_access_token(token)
    await set_rls_user_context(db, user_id)
    session = await current_session(db, user_id, session_id, now())
    if session is None:
        raise ApiError.unauthorized()
    return Actor(user_id, session)


Current = Annotated[Actor, Depends(authenticate)]


@dataclass(frozen=True)
class Pagination:
    limit: int
    offset: int


def pagination(
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    cursor: Annotated[int | None, Query(ge=0, le=100_000)] = None,
) -> Pagination:
    return Pagination(limit, cursor if cursor is not None else offset)


Page = Annotated[Pagination, Depends(pagination)]
