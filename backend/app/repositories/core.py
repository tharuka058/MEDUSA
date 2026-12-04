"""Owner-scoped queries used alongside PostgreSQL row-level security."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import Case, Incident


async def require_owned(db: AsyncSession, query):
    resource = await db.scalar(query)
    if resource is None:
        raise ApiError.missing()
    return resource


def owned_cases(owner):
    return select(Case).where(Case.owner_user_id == owner)


def owned_incidents(owner, case_id):
    return select(Incident).where(Incident.owner_user_id == owner, Incident.case_id == case_id)


async def page(db: AsyncSession, query, limit: int, offset: int, serialize):
    rows = (await db.scalars(query.offset(offset).limit(limit + 1))).all()
    has_more = len(rows) > limit
    return {
        "items": [serialize(row) for row in rows[:limit]],
        "pagination": {
            "limit": limit, "next_cursor": str(offset + limit) if has_more else None,
            "has_more": has_more,
        },
    }
