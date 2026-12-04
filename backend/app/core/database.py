"""SQLAlchemy 2.0 async engine, session factory, and PostgreSQL RLS context helpers."""

from collections.abc import AsyncGenerator
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

settings = get_settings()

engine = create_async_engine(
    settings.connection_url(),
    connect_args={"connect_timeout": 3},
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=10,
    hide_parameters=True,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def set_rls_user_context(session: AsyncSession, user_id: UUID) -> None:
    """Bind the authenticated user UUID to the current PostgreSQL transaction for RLS."""
    await session.execute(
        text("SELECT set_config('app.current_user_id', :uid, true)"),
        {"uid": str(user_id)},
    )


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session."""
    async with AsyncSessionLocal() as session:
        yield session
