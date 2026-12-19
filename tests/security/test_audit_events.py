"""Audit events cover sensitive actions, store no personal details, and stay owner-scoped."""

import json
import logging
from pathlib import Path
import sys
from uuid import uuid4

import pytest
from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from app.core.log_redaction import RedactingFilter, scrub  # noqa: E402
from app.services import audit  # noqa: E402
from test_phase_one_api import BASE, HEADERS, auth_post, bearer, clients, register  # noqa: E402,F401


def test_redact_keeps_only_allowlisted_bounded_values():
    kept = audit.redact({
        "scope": "metadata_sync", "provider": "openai", "count": 3, "all_cases": True,
        "email": "fictional@example.org", "excerpt": "fictional private words", "scope_note": "x",
        "provider_name": "openai", "count_big": 5, "reason": "something else", "all_cases_raw": "yes",
    })
    assert kept == {"scope": "metadata_sync", "provider": "openai", "count": 3, "all_cases": True,
                    "redacted_fields": 7}
    # Values outside the allowed set or of the wrong type are dropped, not stored.
    assert audit.redact({"scope": "Fictional Case Title", "count": True, "all_cases": 1}) == {"redacted_fields": 3}
    assert audit.redact({"count": -1}) == {"redacted_fields": 1}
    assert audit.redact(None) == {}


def test_unregistered_events_are_refused():
    import asyncio

    class Session:
        async def execute(self, _statement):
            raise AssertionError("must not be written")

    for kwargs in ({"event_type": "case.renamed"}, {"event_type": "case.deleted", "outcome": "maybe"},
                   {"event_type": "case.deleted", "resource_type": "email"}):
        with pytest.raises(ValueError):
            asyncio.run(audit.record(Session(), None, **kwargs))


def test_log_scrubber_removes_tokens_emails_addresses_and_credentials():
    raw = ("user fictional.person@example.org from 203.0.113.9 sent Bearer abc.def-ghi "
           "token=Zm9vYmFy password: hunter2 redis://:s3cret@redis:6379/0 "
           "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl "
           "link https://medusa.example/reset-password#token=abcdefgh "
           + "k" * 48)
    clean = scrub(raw)
    for secret in ("fictional.person@example.org", "203.0.113.9", "abc.def-ghi", "Zm9vYmFy", "hunter2",
                   "s3cret", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abcdefgh", "k" * 48):
        assert secret not in clean
    record = logging.LogRecord("medusa", logging.ERROR, __file__, 1, "failed for %s", ("fictional@example.org",), None)
    try:
        raise RuntimeError("fictional@example.org leaked in exception text")
    except RuntimeError:
        import sys
        record.exc_info = sys.exc_info()
    RedactingFilter().filter(record)
    formatted = logging.Formatter().format(record)
    assert "fictional@example.org" not in formatted and "RuntimeError" in formatted


def events(migrator_engine, user_id):
    with migrator_engine.connect() as connection:
        return connection.execute(text(
            "SELECT event_type, resource_type, resource_id, outcome, metadata_json FROM audit_events "
            "WHERE actor_user_id = :id ORDER BY created_at, event_type"
        ), {"id": user_id}).all()


def test_sensitive_actions_are_audited_without_personal_details(clients, migrator_engine):
    client, other, identity = clients
    account = identity()
    owner = bearer(register(client, account))
    user_id = client.get(f"{BASE}/users/me", headers=owner).json()["id"]

    assert auth_post(other, "login", json={"email": account["email"], "password": "fictional wrong"}).status_code == 401
    signed_in = auth_post(other, "login", json={"email": account["email"], "password": account["password"]})
    assert signed_in.status_code == 200

    title = f"Fictional audit case {uuid4().hex}"
    case_id = client.post(f"{BASE}/cases", headers=owner, json={"title": title, "storage_mode": "metadata_sync"}).json()["id"]
    receipt = client.post(f"{BASE}/consent", headers=owner, json={
        "case_id": case_id, "scope": "metadata_sync", "purpose": "Fictional purpose text",
        "provider_disclosed": "medusa_postgres", "granted": True, "policy_version": "vault-v1",
    }).json()["id"]
    assert client.post(f"{BASE}/consent/{receipt}/revoke", headers=owner).status_code == 200
    contact = client.post(f"{BASE}/trusted-contacts", headers=owner, json={"alias": "Fictional Friend Alias"}).json()["id"]
    assert client.delete(f"{BASE}/trusted-contacts/{contact}", headers=owner).status_code == 204
    assert client.post(f"{BASE}/integrations/metadata-sync/disable", headers=owner, json={}).status_code == 200
    assert client.request("DELETE", f"{BASE}/cases/{case_id}", headers=owner,
                          json={"confirmation": "delete"}).status_code == 204
    assert auth_post(other, "logout", headers={**HEADERS, **bearer(signed_in)}).status_code == 204

    rows = events(migrator_engine, user_id)
    kinds = [row.event_type for row in rows]
    for expected in ("auth.registered", "auth.login_failed", "auth.login", "consent.granted", "consent.revoked",
                     "trusted_contact.added", "trusted_contact.removed", "integration.metadata_sync_disabled",
                     "case.deleted", "auth.logout"):
        assert expected in kinds, expected
    by_kind = {row.event_type: row for row in rows}
    assert by_kind["auth.login_failed"].outcome == "denied"
    assert by_kind["auth.login_failed"].metadata_json == {"reason": "bad_credentials"}
    assert by_kind["consent.granted"].metadata_json == {"scope": "metadata_sync", "all_cases": False}
    assert str(by_kind["case.deleted"].resource_id) == case_id
    stored = json.dumps([[str(value) for value in row] for row in rows])
    for private in (account["email"], account["password"], account["display_alias"], title,
                    "Fictional purpose text", "Fictional Friend Alias", "fictional wrong"):
        assert private not in stored


def test_unknown_account_and_account_deletion_leave_only_anonymous_rows(clients, migrator_engine):
    client, _, identity = clients
    count = "SELECT count(*) FROM audit_events WHERE actor_user_id IS NULL AND event_type = :kind"
    with migrator_engine.connect() as connection:
        before_failed = connection.execute(text(count), {"kind": "auth.login_failed"}).scalar_one()
        before_deleted = connection.execute(text(count), {"kind": "account.deleted"}).scalar_one()
    ghost = f"never-registered-{uuid4().hex}@example.org"
    assert auth_post(client, "login", json={"email": ghost, "password": "fictional"}).status_code == 401
    account = identity()
    owner = bearer(register(client, account))
    assert client.request("DELETE", f"{BASE}/users/me", headers=owner,
                          json={"password": account["password"]}).status_code == 204
    with migrator_engine.connect() as connection:
        assert connection.execute(text(count), {"kind": "auth.login_failed"}).scalar_one() == before_failed + 1
        assert connection.execute(text(count), {"kind": "account.deleted"}).scalar_one() == before_deleted + 1
        leaked = connection.execute(text(
            "SELECT count(*) FROM audit_events WHERE metadata_json::text LIKE :ghost OR metadata_json::text LIKE :email"
        ), {"ghost": f"%{ghost}%", "email": f"%{account['email']}%"}).scalar_one()
    assert leaked == 0


def test_audit_rows_are_owner_scoped_and_append_only(clients, app_engine):
    client, other, identity = clients
    first = bearer(register(client, identity()))
    first_id = client.get(f"{BASE}/users/me", headers=first).json()["id"]
    second = bearer(register(other, identity()))
    second_id = other.get(f"{BASE}/users/me", headers=second).json()["id"]
    from sqlalchemy.exc import DBAPIError

    with app_engine.connect() as connection:
        with connection.begin():
            connection.execute(text("SELECT set_config('app.current_user_id', :id, true)"), {"id": second_id})
            visible = connection.execute(text("SELECT DISTINCT actor_user_id FROM audit_events")).scalars().all()
            assert [str(value) for value in visible] == [second_id]
        with pytest.raises(DBAPIError):
            with connection.begin():
                connection.execute(text("SELECT set_config('app.current_user_id', :id, true)"), {"id": second_id})
                # Writing a row that names another account is refused by RLS.
                connection.execute(text(
                    "INSERT INTO audit_events (actor_user_id, event_type, outcome) VALUES (:id, 'case.deleted', 'success')"
                ), {"id": first_id})
