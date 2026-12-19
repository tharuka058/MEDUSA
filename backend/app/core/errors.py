"""Public error envelopes that never echo request payloads or driver errors."""

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, headers=None):
        self.status = status
        self.code = code
        self.message = message
        self.headers = headers

    @classmethod
    def unauthorized(cls):
        return cls(401, "UNAUTHORIZED", "Authentication failed or session expired.", {"WWW-Authenticate": "Bearer"})

    @classmethod
    def missing(cls):
        return cls(404, "NOT_FOUND", "Resource not found.")


def error_response(error: ApiError, details=None) -> JSONResponse:
    return JSONResponse(
        status_code=error.status, headers=error.headers,
        content={"error": {
            "code": error.code, "message": error.message, "details": details or [],
            "request_id": str(uuid4()), "timestamp": datetime.now(timezone.utc).isoformat(),
        }},
    )


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def api_error(_request: Request, exc: ApiError):
        return error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, exc: RequestValidationError):
        details = [
            {"field": ".".join(str(part) for part in item["loc"] if part in SAFE_FIELDS),
             "issue": "invalid"}
            for item in exc.errors()
        ]
        return error_response(ApiError(400, "VALIDATION_ERROR", "Check the information you entered."), details)

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, exc: HTTPException):
        if exc.status_code == 404:
            return error_response(ApiError.missing())
        return error_response(ApiError(exc.status_code, "HTTP_ERROR", "Request could not be completed."))

    @app.exception_handler(Exception)
    async def unexpected_error(_request: Request, _exc: Exception):
        return error_response(ApiError(500, "INTERNAL_ERROR", "Request could not be completed."))


SAFE_FIELDS = {
    "email", "password", "display_alias", "language", "theme", "title", "incident_type",
    "platform", "occurred_at", "storage_mode", "status", "case_id", "incident_id",
    "limit", "offset", "purpose", "scope", "device_label", "confirmation", "quick_exit_url",
    "review_status", "occurred_from", "occurred_to", "order", "enabled", "token", "code", "matches",
}
