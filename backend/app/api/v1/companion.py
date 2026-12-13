"""Ephemeral companion questions with per-request external text approval."""

import asyncio
from collections import deque
from datetime import timedelta
from hashlib import sha256
import json
from time import monotonic
from typing import Literal

import jwt
from pydantic import Field

from fastapi import APIRouter
from app.api.v1.dependencies import Current
from app.core.config import get_settings
from app.core.errors import ApiError
from app.schemas.phase_one import Input
from app.services.auth import now
from app.services import companion as service

router = APIRouter(prefix="/companion", tags=["Platform companion"])
settings = get_settings()
slots = asyncio.Semaphore(2)
attempts = {}
audience = f"{settings.jwt_audience}:companion-preview"


class Turn(Input):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=2000)


class Question(Input):
    message: str = Field(min_length=1, max_length=1000, pattern=r"\S")
    history: list[Turn] = Field(default_factory=list, max_length=6)
    page: str = Field(default="", max_length=100)
    language: Literal["en", "si", "ta"] = "en"


class Chat(Question):
    mode: Literal["guide", "ai"] = "guide"
    approved: bool = False
    preview_token: str = Field(default="", max_length=2000)


def available():
    return bool(settings.ai_external_enabled and settings.ai_openai_model and settings.openai_api_key.get_secret_value())


def bounded(actor):
    current = monotonic()
    for key in list(attempts):
        if attempts[key][-1] < current - 60:
            del attempts[key]
    key = str(actor.session.id)
    if key not in attempts:
        if len(attempts) >= 2000:
            raise ApiError(429, "RATE_LIMITED", "The companion is busy. Try again shortly.")
        attempts[key] = deque()
    history = attempts[key]
    while history and history[0] < current - 60:
        history.popleft()
    if len(history) >= 24:
        raise ApiError(429, "RATE_LIMITED", "Please wait a minute before asking more questions.")
    history.append(current)


def digest(payload):
    return sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


@router.get("/status")
async def status(_actor: Current):
    return {"ai_available": available(), "provider": "OpenAI" if available() else None,
            "model": settings.ai_openai_model if available() else None,
            "guide_language": "en", "history_stored": False}


@router.post("/preview")
async def preview(data: Question, actor: Current):
    bounded(actor)
    if not available():
        raise ApiError(503, "AI_UNAVAILABLE", "AI chat is not configured. Use the platform guide instead.")
    payload = service.prepared(data)
    token = jwt.encode({"sub": str(actor.user_id), "sid": str(actor.session.id), "digest": digest(payload),
                        "model": settings.ai_openai_model, "exp": now() + timedelta(minutes=5),
                        "aud": audience, "iss": settings.jwt_issuer}, settings.signing_key, algorithm=settings.jwt_algorithm)
    return {"payload": payload, "preview_token": token, "provider": "OpenAI", "model": settings.ai_openai_model}


@router.post("/chat")
async def chat(data: Chat, actor: Current):
    bounded(actor)
    payload = service.prepared(data)
    if data.mode == "guide":
        return service.local_answer(payload)
    if not data.approved:
        raise ApiError(403, "CONSENT_REQUIRED", "Preview and approve the text before each external AI request.")
    if not available():
        raise ApiError(503, "AI_UNAVAILABLE", "AI chat is not configured. Use the platform guide instead.")
    try:
        claims = jwt.decode(data.preview_token, settings.verification_key, algorithms=[settings.jwt_algorithm],
                            audience=audience, issuer=settings.jwt_issuer,
                            options={"require": ["sub", "sid", "digest", "model", "exp", "aud", "iss"]})
    except jwt.InvalidTokenError:
        raise ApiError(403, "CONSENT_REQUIRED", "Preview this question again; the approval preview expired.") from None
    if (claims["sub"], claims["sid"], claims["digest"], claims["model"]) != (
        str(actor.user_id), str(actor.session.id), digest(payload), settings.ai_openai_model,
    ):
        raise ApiError(403, "CONSENT_REQUIRED", "The question or provider changed. Preview and approve again.")
    if slots.locked():
        raise ApiError(429, "RATE_LIMITED", "AI chat is busy. Try again shortly.")
    async with slots:
        try:
            async with asyncio.timeout(18):
                return await service.external_answer(payload, model=settings.ai_openai_model,
                                                     key=settings.openai_api_key.get_secret_value())
        except Exception:
            # No question, provider body or exception payload is logged or stored.
            return service.local_answer(payload, fallback=True)
