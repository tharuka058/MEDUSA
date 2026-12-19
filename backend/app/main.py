"""MEDUSA ASGI application."""

import logging
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1.auth import router as auth_router
from app.api.v1.analysis import router as analysis_router
from app.api.v1.advanced import router as advanced_router
from app.api.v1.attack_chain import router as attack_chain_router
from app.api.v1.core import router as core_router
from app.api.v1.evidence import router as evidence_router
from app.api.v1.integrations import router as integrations_router
from app.api.v1.reporting import router as reporting_router
from app.api.v1.prevention import router as prevention_router
from app.api.v1.companion import router as companion_router
from app.api.v1.trusted_circle import router as trusted_circle_router
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.errors import ApiError, error_response, install_error_handlers
from app.core.log_redaction import install as install_log_redaction
from app.core.request_limits import RequestLimits

SCHEMA_REVISION = "0011_contact_verification"
settings = get_settings()
install_log_redaction()
development = settings.app_env == "development"
allowed_hosts = {"localhost", "127.0.0.1", "::1", "backend", "testserver"} | {
    urlsplit(origin).hostname for origin in settings.allowed_origins
}
app = FastAPI(
    title="MEDUSA API",
    version="0.9.0",
    telemetry={"tracing": False, "metrics": False, "logs": False, "auto_configure": False},
    docs_url="/api/v1/docs" if development else None,
    redoc_url=None,
    openapi_url="/api/v1/openapi.json" if development else None,
)
install_error_handlers(app)
app.include_router(auth_router, prefix="/api/v1")
app.include_router(core_router, prefix="/api/v1")
app.include_router(evidence_router, prefix="/api/v1")
app.include_router(analysis_router, prefix="/api/v1")
app.include_router(advanced_router, prefix="/api/v1")
app.include_router(attack_chain_router, prefix="/api/v1")
app.include_router(reporting_router, prefix="/api/v1")
app.include_router(prevention_router, prefix="/api/v1")
app.include_router(integrations_router, prefix="/api/v1")
app.include_router(companion_router, prefix="/api/v1")
app.include_router(trusted_circle_router, prefix="/api/v1")
app.add_middleware(RequestLimits)


@app.middleware("http")
async def private_responses(request: Request, call_next):
    try:
        try:
            origin = urlsplit(f"//{request.headers.get('host', '')}")
            host = None if origin.username or origin.password or origin.path or origin.query or origin.fragment else origin.hostname
        except ValueError:
            host = None
        if host not in allowed_hosts:
            response = error_response(ApiError(400, "INVALID_HOST", "This host is unavailable."))
        else:
            response = await call_next(request)
    except Exception:
        logging.getLogger("medusa").error("API request failed")
        response = error_response(ApiError(500, "INTERNAL_ERROR", "Request could not be completed."))
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-MEDUSA-CSRF"],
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
        return error_response(ApiError(503, "DATABASE_NOT_READY", "Database unavailable."))
    return {"status": "ok", "database": "connected"}
