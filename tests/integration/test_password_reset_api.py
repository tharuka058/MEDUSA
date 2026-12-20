"""Password reset with fictional accounts: non-enumerating requests, single use, expiry and session revocation."""

from hashlib import sha256
import re

import pytest
from sqlalchemy import text

from app.api.v1 import auth
from app.core import rate_limit
from test_phase_one_api import BASE, HEADERS, auth_post, bearer, clients, register  # noqa: F401

NEW_PASSWORD = "fictional reset passphrase 2026"


class Capture:
    name = "capture"

    def __init__(self):
        self.sent = []

    async def send(self, message):
        self.sent.append(message)


@pytest.fixture
def outbox(monkeypatch):
    capture = Capture()
    monkeypatch.setattr(auth, "mailer", capture)
    return capture


def ask(client, email, **extra):
    return auth_post(client, "password-reset/request", json={"email": email, **extra})


def token_from(message):
    match = re.search(r"/reset-password#token=([A-Za-z0-9_-]+)", message.body)
    assert match, "reset link missing"
    return match.group(1)


def confirm(client, token, password=NEW_PASSWORD):
    return auth_post(client, "password-reset/confirm", json={"token": token, "password": password})


def test_request_never_reveals_whether_an_account_exists(clients, outbox, migrator_engine):  # noqa: F811
    client, _, identity = clients
    user = identity()
    register(client, user)
    known = ask(client, user["email"])
    unknown = ask(client, identity()["email"])
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert len(outbox.sent) == 1 and outbox.sent[0].to == user["email"]
    message = outbox.sent[0]
    assert message.subject == "Password change request"
    for word in ("abuse", "harass", "safety", "evidence", "case"):
        assert word not in message.body.lower()
    token = token_from(message)
    with migrator_engine.connect() as connection:
        stored = connection.execute(text(
            "SELECT t.token_hash, t.expires_at - t.created_at AS ttl FROM password_reset_tokens t "
            "JOIN users u ON u.id = t.user_id WHERE u.email = :email"
        ), {"email": user["email"]}).one()
    assert stored.token_hash == sha256(token.encode()).hexdigest() and token not in stored.token_hash
    assert stored.ttl.total_seconds() == 30 * 60


def test_reset_changes_password_signs_out_everywhere_and_is_single_use(clients, outbox, migrator_engine):  # noqa: F811
    first, second, identity = clients
    user = identity()
    original = bearer(register(first, user))
    other_device = bearer(auth_post(second, "login", json={"email": user["email"], "password": user["password"]}))
    ask(first, user["email"], language="si")
    assert outbox.sent[0].subject == "මුරපදය වෙනස් කිරීමේ ඉල්ලීම"
    token = token_from(outbox.sent[0])

    weak = confirm(first, token, "password1234")
    assert weak.status_code == 400 and "password1234" not in weak.text
    done = confirm(first, token)
    assert done.status_code == 204, done.text
    for client, headers in ((first, original), (second, other_device)):
        assert client.get(f"{BASE}/users/me", headers=headers).status_code == 401
        assert auth_post(client, "refresh").status_code == 401
    assert auth_post(first, "login", json={"email": user["email"], "password": user["password"]}).status_code == 401
    assert auth_post(first, "login", json={"email": user["email"], "password": NEW_PASSWORD}).status_code == 200

    reused = confirm(first, token, "another fictional passphrase")
    assert reused.status_code == 400 and reused.json()["error"]["code"] == "RESET_LINK_INVALID"
    with migrator_engine.connect() as connection:
        events = connection.execute(text(
            "SELECT event_type FROM audit_events a JOIN users u ON u.id = a.actor_user_id "
            "WHERE u.email = :email AND event_type LIKE 'auth.password_reset_%' ORDER BY a.created_at"
        ), {"email": user["email"]}).scalars().all()
    assert events == ["auth.password_reset_requested", "auth.password_reset_completed"]


def test_older_links_are_superseded_and_expired_links_fail(clients, outbox, migrator_engine):  # noqa: F811
    client, _, identity = clients
    user = identity()
    register(client, user)
    ask(client, user["email"])
    ask(client, user["email"])
    older, newer = (token_from(message) for message in outbox.sent)
    assert confirm(client, older).status_code == 400
    with migrator_engine.begin() as connection:
        connection.execute(text(
            "UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', "
            "expires_at = now() - interval '90 minutes' WHERE token_hash = :digest"
        ), {"digest": sha256(newer.encode()).hexdigest()})
    expired = confirm(client, newer)
    assert expired.status_code == 400 and expired.json()["error"]["code"] == "RESET_LINK_INVALID"
    assert confirm(client, "A" * 43).status_code == 400
    assert confirm(client, "not a token!").status_code == 400


def test_per_account_and_per_address_limits(clients, outbox, monkeypatch):  # noqa: F811
    client, _, identity = clients
    user = identity()
    register(client, user)
    for _ in range(4):
        assert ask(client, user["email"]).status_code == 202
    assert len(outbox.sent) == 3  # the fourth request in an hour is accepted but sends nothing

    monkeypatch.setattr(auth, "limits", {**auth.limits, "reset_request": 1})
    monkeypatch.setattr(rate_limit, "limiter", rate_limit.MemoryLimiter())
    assert ask(client, identity()["email"]).status_code == 202
    limited = ask(client, identity()["email"])
    assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0


def test_reset_endpoints_require_the_cookie_request_guard(clients, outbox):  # noqa: F811
    client, _, identity = clients
    assert auth_post(client, "password-reset/request", headers={}, json={"email": identity()["email"]}).status_code == 403
    other_origin = {**HEADERS, "Origin": "https://other.example.org"}
    assert auth_post(client, "password-reset/confirm", headers=other_origin,
                     json={"token": "A" * 43, "password": NEW_PASSWORD}).status_code == 403
    assert ask(client, "not-an-email").status_code == 400
    assert outbox.sent == []


def test_disabled_reset_is_unavailable_for_everyone(clients, monkeypatch):
    from app.services.mail import DisabledMailProvider

    client, _, identity = clients
    user = identity()
    register(client, user)
    monkeypatch.setattr(auth, "mailer", DisabledMailProvider())
    for email in (user["email"], identity()["email"]):
        result = ask(client, email)
        assert result.status_code == 503
        assert result.json()["error"]["code"] == "RESET_UNAVAILABLE"
