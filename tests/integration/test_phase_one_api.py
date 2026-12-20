"""Phase 1 API tests against the restricted role and a real PostgreSQL database."""

import asyncio
from datetime import datetime, timedelta, timezone
from secrets import token_urlsafe
import sys
from uuid import uuid4

from fastapi.testclient import TestClient
import jwt
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.v1 import auth
from app.core import database, rate_limit
from app.core.config import get_settings
from app.main import app
from app.models import User

BASE = "/api/v1"
ORIGIN = get_settings().allowed_origins[0]
HEADERS = {"Origin": ORIGIN, "X-MEDUSA-CSRF": "1"}


@pytest.fixture
def clients(app_engine, migrator_engine, monkeypatch):
    engine = create_async_engine(app_engine.url, poolclass=NullPool, hide_parameters=True)
    monkeypatch.setattr(database, "AsyncSessionLocal", async_sessionmaker(engine, expire_on_commit=False))
    monkeypatch.setattr(rate_limit, "limiter", rate_limit.MemoryLimiter())
    options = {"loop_factory": asyncio.SelectorEventLoop} if sys.platform == "win32" else {}
    created = []
    with TestClient(app, base_url=ORIGIN, backend_options=options) as first, TestClient(
        app, base_url=ORIGIN, backend_options=options,
    ) as second:
        def identity():
            email = f"phase1-{uuid4().hex}@example.org"
            created.append(email)
            return {"email": email, "password": token_urlsafe(24), "display_alias": "Fictional User"}

        yield first, second, identity
    with migrator_engine.begin() as connection:
        for email in created:
            connection.execute(text(
                "DELETE FROM audit_events WHERE actor_user_id IN (SELECT id FROM users WHERE email = :email)"
            ), {"email": email})
            connection.execute(text("DELETE FROM users WHERE email = :email"), {"email": email})


def auth_post(client, action, **kwargs):
    return client.post(f"{BASE}/auth/{action}", headers=kwargs.pop("headers", HEADERS), **kwargs)


def bearer(response):
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def register(client, account):
    response = auth_post(client, "register", json=account)
    assert response.status_code == 201, response.text
    return response


def test_registration_login_and_duplicate(clients):
    first, second, identity = clients
    credentials = identity()
    response = register(first, credentials)
    assert "HttpOnly" in response.headers["set-cookie"]
    assert "SameSite=lax" in response.headers["set-cookie"]
    assert "access_token" in response.json()
    duplicate = auth_post(second, "register", json=credentials)
    assert duplicate.status_code == 409
    assert credentials["email"] not in duplicate.text
    signed_in = auth_post(second, "login", json={"email": credentials["email"], "password": credentials["password"]})
    assert signed_in.status_code == 200, signed_in.text
    profile = second.get(f"{BASE}/users/me", headers=bearer(signed_in))
    assert profile.json()["profile"]["display_alias"] == credentials["display_alias"]
    assert credentials["email"] not in profile.text


def test_password_validation_and_login_enumeration(clients):
    first, _, identity = clients
    user = identity()
    rejected = auth_post(first, "register", json={**user, "password": "short"})
    assert rejected.status_code == 400
    assert "short" not in rejected.text
    assert auth_post(first, "register", json={**user, "password": "password1234"}).status_code == 400
    register(first, user)
    known = auth_post(first, "login", json={"email": user["email"], "password": "incorrect"})
    unknown = auth_post(first, "login", json={"email": identity()["email"], "password": "incorrect"})
    for response in (known, unknown):
        assert response.status_code == 401
    assert known.json()["error"]["message"] == unknown.json()["error"]["message"]


@pytest.mark.parametrize("claim", ["signature", "exp", "iss", "aud"])
def test_invalid_tokens(clients, claim):
    first, _, identity = clients
    token = register(first, identity()).json()["access_token"]
    settings = get_settings()
    claims = jwt.decode(token, options={"verify_signature": False})
    key = settings.signing_key
    if claim == "signature":
        if settings.jwt_algorithm != "HS256":
            token = token[:-4] + "abcd"
        else:
            key = token_urlsafe(48)
    elif claim == "exp":
        claims[claim] = datetime.now(timezone.utc) - timedelta(seconds=1)
    else:
        claims[claim] = "wrong"
    if claim != "signature" or settings.jwt_algorithm == "HS256":
        token = jwt.encode(claims, key, algorithm=settings.jwt_algorithm)
    response = first.get(f"{BASE}/cases", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_missing_auth_and_cookie_csrf(clients):
    first, _, identity = clients
    assert first.get(f"{BASE}/cases").status_code == 401
    assert auth_post(first, "register", headers={}, json=identity()).status_code == 403
    register(first, identity())
    rejected = auth_post(first, "refresh", headers={**HEADERS, "Origin": "https://other.example.org"})
    assert rejected.status_code == 403
    assert "access-control-allow-origin" not in rejected.headers
    assert auth_post(first, "refresh", headers={"Origin": ORIGIN}).status_code == 403
    assert auth_post(first, "refresh").status_code == 200


def test_refresh_rotation_and_reuse_revokes_family(clients, migrator_engine):
    first, second, identity = clients
    original = register(first, identity())
    old_cookie = first.cookies[auth.COOKIE]
    rotated = auth_post(first, "refresh")
    assert rotated.status_code == 200, rotated.text
    assert first.cookies[auth.COOKIE] != old_cookie
    assert first.get(f"{BASE}/cases", headers=bearer(original)).status_code == 401
    assert first.get(f"{BASE}/cases", headers=bearer(rotated)).status_code == 200
    second.cookies.set(auth.COOKIE, old_cookie, path=auth.COOKIE_PATH)
    assert auth_post(second, "refresh").status_code == 401
    assert first.get(f"{BASE}/cases", headers=bearer(rotated)).status_code == 401
    assert auth_post(first, "refresh").status_code == 401
    with migrator_engine.connect() as connection:
        assert connection.scalar(text(
            "SELECT count(*) FROM audit_events WHERE actor_user_id = :id AND event_type = 'auth.token_reuse_revoked'"
        ), {"id": original.json()["user"]["id"]}) == 1


def test_logout_and_session_revocation(clients):
    first, second, identity = clients
    user = identity()
    owner = bearer(register(first, user))
    alternate = auth_post(second, "login", json={"email": user["email"], "password": user["password"]})
    sessions = first.get(f"{BASE}/auth/sessions", headers=owner)
    assert sessions.status_code == 200, sessions.text
    session_id = next(row["id"] for row in sessions.json()["items"] if not row["current"])
    assert first.delete(f"{BASE}/auth/sessions/{session_id}", headers=owner).status_code == 204
    assert second.get(f"{BASE}/users/me", headers=bearer(alternate)).status_code == 401
    assert auth_post(second, "refresh").status_code == 401
    assert auth_post(first, "logout", headers={**HEADERS, **owner}).status_code == 204
    assert first.get(f"{BASE}/users/me", headers=owner).status_code == 401
    assert auth_post(first, "refresh").status_code == 401


def test_login_rate_limit(clients, monkeypatch):
    first, _, identity = clients
    monkeypatch.setattr(auth, "limits", {**auth.limits, "login": 1})
    monkeypatch.setattr(rate_limit, "limiter", rate_limit.MemoryLimiter(clock=lambda: 100.0))
    credentials = {"email": identity()["email"], "password": "incorrect"}
    assert auth_post(first, "login", json=credentials).status_code == 401
    response = auth_post(first, "login", json=credentials)
    assert response.status_code == 429
    assert int(response.headers["Retry-After"]) > 0


def test_runtime_role_cannot_update_account_role(app_engine):
    from sqlalchemy.exc import ProgrammingError

    with app_engine.connect() as connection:
        connection.execute(
            text("SELECT set_config('app.current_user_id', :id, true)"),
            {"id": "11111111-1111-4111-8111-111111111101"},
        )
        with pytest.raises(ProgrammingError):
            connection.execute(User.__table__.update().values(role="admin"))


def test_private_workflow_persistence_and_consent(clients):
    first, second, identity = clients
    user_a, user_b = identity(), identity()
    owner = bearer(register(first, user_a))
    other = bearer(register(second, user_b))
    created = first.post(f"{BASE}/cases", headers=owner, json={"title": "Fictional case"})
    assert created.status_code == 201, created.text
    case_path = f"{BASE}/cases/{created.json()['id']}"
    assert second.get(case_path, headers=other).status_code == 404
    assert second.patch(case_path, headers=other, json={"title": "Wrong account"}).status_code == 404
    assert first.patch(case_path, headers=owner, json={"title": "Updated case"}).status_code == 200
    incident = first.post(f"{case_path}/incidents", headers=owner, json={
        "incident_type": "harassment", "title": "Fictional incident", "occurred_at": "2026-01-01T12:00:00Z",
    })
    assert incident.status_code == 201, incident.text
    incident_path = f"{case_path}/incidents/{incident.json()['id']}"
    assert second.get(f"{case_path}/incidents", headers=other).status_code == 404
    assert second.get(incident_path, headers=other).status_code == 404
    assert second.patch(incident_path, headers=other, json={"title": "Wrong account"}).status_code == 404
    assert second.delete(incident_path, headers=other).status_code == 404
    assert first.patch(incident_path, headers=owner, json={"platform": "Fictional platform"}).status_code == 200
    assert second.get(f"{BASE}/cases", headers=other).json()["items"] == []
    other_case = second.post(f"{BASE}/cases", headers=other, json={"title": "Second fictional case"})
    assert other_case.status_code == 201
    other_path = f"{BASE}/cases/{other_case.json()['id']}"
    other_incident = second.post(f"{other_path}/incidents", headers=other, json={
        "incident_type": "impersonation", "title": "Second fictional incident",
    })
    assert other_incident.status_code == 201
    assert first.get(other_path, headers=owner).status_code == 404
    assert first.get(f"{other_path}/incidents/{other_incident.json()['id']}", headers=owner).status_code == 404
    updated = first.patch(f"{BASE}/users/me/preferences", headers=owner, json={"theme": "dark"})
    assert updated.status_code == 200, updated.text
    assert first.patch(f"{BASE}/users/me/profile", headers=owner, json={"display_alias": "Private alias"}).status_code == 200
    assert first.patch(f"{BASE}/users/me/profile", headers=owner, json={"role": "admin"}).status_code == 400

    receipt_body = {"case_id": created.json()["id"], "scope": "metadata_sync", "purpose": "Fictional purpose",
                    "granted": True, "policy_version": "test-v1"}
    assert second.post(f"{BASE}/consent", headers=other, json=receipt_body).status_code == 404
    receipt = first.post(f"{BASE}/consent", headers=owner, json=receipt_body)
    assert receipt.status_code == 201, receipt.text
    revoke = f"{BASE}/consent/{receipt.json()['id']}/revoke"
    assert second.get(f"{BASE}/consent", headers=other).json()["items"] == []
    assert second.post(revoke, headers=other).status_code == 404
    revocation = first.post(revoke, headers=owner)
    assert revocation.json()["revoked_at"]
    assert first.post(revoke, headers=owner).json()["revoked_at"] == revocation.json()["revoked_at"]

    assert auth_post(first, "logout", headers={**HEADERS, **owner}).status_code == 204
    renewed = bearer(auth_post(first, "login", json={"email": user_a["email"], "password": user_a["password"]}))
    assert first.get(case_path, headers=renewed).json()["summary"]["incidents"] == 1
    saved = first.get(f"{case_path}/incidents", headers=renewed).json()["items"]
    assert saved[0]["title"] == "Fictional incident"
    assert saved[0]["platform"] == "Fictional platform"
    assert first.get(f"{BASE}/users/me", headers=renewed).json()["preferences"]["theme"] == "dark"
    assert first.delete(incident_path, headers=renewed).status_code == 204
    assert first.get(incident_path, headers=renewed).status_code == 404
    assert first.request("DELETE", case_path, headers=renewed, json={"confirmation": "delete"}).status_code == 204
    assert first.get(case_path, headers=renewed).status_code == 404
    deleted = first.request("DELETE", f"{BASE}/users/me", headers=renewed, json={"password": user_a["password"]})
    assert deleted.status_code == 204



def test_quick_incident_creates_case_and_incident_atomically_and_checks_ownership(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    endpoint = f"{BASE}/incidents/quick-record"
    assert first.post(endpoint, json={"title": "Fictional record"}).status_code == 401
    assert first.post(endpoint, headers=owner, json={"title": "  "}).status_code == 400
    assert first.get(f"{BASE}/cases", headers=owner).json()["items"] == []
    created = first.post(endpoint, headers=owner, json={"title": "Fictional record"})
    assert created.status_code == 201, created.text
    result = created.json()
    case_id = result["case"]["id"]
    assert result["case"]["title"] == result["incident"]["title"] == "Fictional record"
    assert result["case"]["storage_mode"] == "device_only"
    assert result["incident"]["case_id"] == case_id
    assert result["incident"]["incident_type"] == "other"
    assert second.post(endpoint, headers=other, json={"case_id": case_id, "title": "Fictional unauthorized"}).status_code == 404
    assert second.get(f"{BASE}/cases", headers=other).json()["items"] == []
    followup = first.post(endpoint, headers=owner, json={
        "case_id": case_id, "title": "Fictional follow-up", "incident_type": "threat", "platform": "Instagram",
    })
    assert followup.status_code == 201
    assert followup.json()["case"]["id"] == case_id
    assert len(first.get(f"{BASE}/cases", headers=owner).json()["items"]) == 1
    items = first.get(f"{BASE}/cases/{case_id}/incidents", headers=owner).json()["items"]
    assert {item["title"] for item in items} == {"Fictional record", "Fictional follow-up"}
