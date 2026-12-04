"""Minimal FastAPI health application for Phase 0 infrastructure readiness."""

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal

SCHEMA_REVISION = "0003_phase_zero_integrity"
development = get_settings().app_env == "development"
app = FastAPI(
    title="MEDUSA API",
    version="0.1.0",
    docs_url="/api/v1/docs" if development else None,
    redoc_url=None,
    openapi_url="/api/v1/openapi.json" if development else None,
)


@app.get("/api/v1/health", response_model=None)
async def health_check() -> dict[str, str] | JSONResponse:
    """Report readiness only when the restricted role sees the expected schema."""
    try:
        async with AsyncSessionLocal() as session:
            ready = await session.scalar(
                text(
                    "SELECT EXISTS (SELECT 1 FROM public.alembic_version WHERE version_num = :revision) "
                    "AND rolname = 'medusa_app' AND NOT (rolsuper OR rolbypassrls) "
                    "FROM pg_roles WHERE rolname = current_user"
                ),
                {"revision": SCHEMA_REVISION},
            )
    except SQLAlchemyError:
        ready = False
    if not ready:
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "DATABASE_NOT_READY", "message": "Database unavailable."}},
        )
    return {"status": "ok", "database": "connected"}
