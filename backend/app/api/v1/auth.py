"""Cookie-based authentication and bearer session management."""

from collections import deque
from datetime import datetime, timezone
from math import ceil
from secrets import compare_digest
from threading import Lock
from time import monotonic
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response

from app.api.v1.dependencies import Current, Db, Page
from app.core.config import get_settings
from app.core.errors import ApiError, error_response
from app.core.security import protect_cookie_request, refresh_digest
from app.repositories import auth as repo
from app.repositories.core import page
from app.schemas.phase_one import Login, PasswordResetConfirm, PasswordResetRequest, Register
from app.services import auth as service
from app.services import mail

router = APIRouter(prefix="/auth", tags=["Authentication"])
settings = get_settings()
mailer: mail.MailProvider = mail.provider_from_settings(settings)
COOKIE = "__Secure-medusa_refresh" if settings.secure_cookie else "medusa_refresh"
COOKIE_PATH = "/api/v1/auth"
limits = {
    "register": 5, "login": 10, "refresh": 20, "logout": 20, "sessions": 30, "revoke": 20,
    "reset_request": 5, "reset_confirm": 10,
}
attempts: dict[tuple[str, str], deque[float]] = {}
rate_lock = Lock()
last_cleanup = 0.0


def limit(request: Request, action: str):
    global last_cleanup
    client = request.client.host if request.client else "unknown"
    key = (client, action)
    with rate_lock:
        current = monotonic()
        cutoff = current - 60
        if current - last_cleanup >= 60:
            for stale in [key for key, history in attempts.items() if history[-1] <= cutoff]:
                del attempts[stale]
            last_cleanup = current
        if key not in attempts and len(attempts) >= 20_000:
            raise ApiError(429, "RATE_LIMITED", "Too many requests. Try again shortly.", {"Retry-After": "60"})
        history = attempts.setdefault(key, deque())
        while history and history[0] <= cutoff:
            history.popleft()
        if len(history) >= limits[action]:
            remaining = max(1, ceil(history[0] - cutoff))
            raise ApiError(429, "RATE_LIMITED", "Too many requests. Try again shortly.", {"Retry-After": str(remaining)})
        history.append(current)


def read_cookie(request: Request) -> str:
    token = request.cookies.get(COOKIE, "")
    if not 32 <= len(token) <= 128 or not token.isascii():
        raise ApiError.unauthorized()
    return token


def set_cookie(response: Response, token: str):
    response.set_cookie(
        COOKIE, token, max_age=settings.refresh_token_expire_days * 86_400,
        httponly=True, secure=settings.secure_cookie, samesite="lax", path=COOKIE_PATH,
    )


def clear_cookie(response: Response):
    response.delete_cookie(COOKIE, path=COOKIE_PATH, secure=settings.secure_cookie, httponly=True, samesite="lax")


@router.post("/register", status_code=201, dependencies=[Depends(protect_cookie_request)])
async def register(request: Request, response: Response, data: Register, db: Db):
    limit(request, "register")
    payload, token = await service.register(db, data)
    set_cookie(response, token)
    return payload


@router.post("/login", dependencies=[Depends(protect_cookie_request)])
async def login(request: Request, response: Response, data: Login, db: Db):
    limit(request, "login")
    payload, token = await service.login(db, data)
    set_cookie(response, token)
    return payload


RESET_ACCEPTED = {
    "status": "accepted",
    "message": "If an account uses that email, a link to choose a new password is on its way.",
}


@router.post("/password-reset/request", status_code=202, dependencies=[Depends(protect_cookie_request)])
async def request_password_reset(request: Request, data: PasswordResetRequest, db: Db, background: BackgroundTasks):
    limit(request, "reset_request")
    token = await service.request_password_reset(db, data)
    if token is not None:
        # The fragment keeps the token out of server logs and Referer headers.
        link = f"{settings.app_url}/reset-password#token={token}"
        background.add_task(mailer.send, mail.reset_message(data.email, link, data.language, settings))
    # Identical response either way, so it never reveals whether an account exists.
    return RESET_ACCEPTED


@router.post("/password-reset/confirm", status_code=204, dependencies=[Depends(protect_cookie_request)])
async def confirm_password_reset(request: Request, data: PasswordResetConfirm, db: Db):
    limit(request, "reset_confirm")
    await service.confirm_password_reset(db, data)
    response = Response(status_code=204)
    clear_cookie(response)
    return response


@router.post("/refresh", dependencies=[Depends(protect_cookie_request)])
async def refresh(request: Request, response: Response, db: Db):
    limit(request, "refresh")
    try:
        payload, token = await service.refresh(db, read_cookie(request))
    except ApiError as error:
        rejected = error_response(error)
        clear_cookie(rejected)
        return rejected
    set_cookie(response, token)
    return payload


@router.post("/logout", status_code=204, dependencies=[Depends(protect_cookie_request)])
async def logout(request: Request, db: Db, actor: Current):
    limit(request, "logout")
    if not compare_digest(refresh_digest(read_cookie(request)), actor.session.refresh_token_hash):
        raise ApiError.unauthorized()
    await repo.revoke(db, actor.session.id, "logout")
    await db.commit()
    response = Response(status_code=204)
    clear_cookie(response)
    return response


@router.get("/sessions")
async def sessions(request: Request, db: Db, actor: Current, pagination: Page):
    limit(request, "sessions")
    query = repo.active_sessions(actor.user_id, datetime.now(timezone.utc))
    return await page(
        db, query.order_by(query.selected_columns.created_at.desc(), query.selected_columns.id),
        pagination.limit, pagination.offset,
        lambda session: {
            "id": session.id, "device_label": session.device_label,
            "created_at": session.created_at, "expires_at": session.expires_at,
            "current": session.id == actor.session.id,
        },
    )


@router.delete("/sessions/{session_id}", status_code=204)
async def revoke_session(session_id: UUID, request: Request, db: Db, actor: Current):
    limit(request, "revoke")
    if not await repo.revoke(db, session_id, "user_revoked"):
        raise ApiError.missing()
    await db.commit()
    response = Response(status_code=204)
    if session_id == actor.session.id:
        clear_cookie(response)
    return response
