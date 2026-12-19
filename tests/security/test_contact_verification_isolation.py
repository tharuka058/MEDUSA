"""Verification sessions are visible only to their two participants and change only through definer functions."""

from pathlib import Path
import sys

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from test_phase_one_api import BASE, bearer, clients, register  # noqa: E402,F401
from test_trusted_circle_verification_api import add_contact, path  # noqa: E402


def scoped(connection, user_id):
    connection.execute(text("SELECT set_config('app.current_user_id', :id, true)"), {"id": user_id})


def test_outsiders_cannot_see_join_or_confirm_a_check(clients, app_engine):  # noqa: F811
    first, second, identity = clients
    ana_user, ben_user, cara_user = register(first, identity()), register(second, identity()), register(first, identity())
    ana, ben, cara = bearer(ana_user), bearer(ben_user), bearer(cara_user)
    ana_contact, ben_contact = add_contact(first, ana, "Fictional Ben"), add_contact(second, ben, "Fictional Ana")
    cara_contact = add_contact(first, cara, "Fictional Ana")
    code = first.post(path(ana_contact), headers=ana).json()["invite_code"]
    second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": code})

    # Another account cannot address someone else's contact entries at all.
    assert first.get(path(ana_contact), headers=cara).status_code == 404
    assert first.post(f"{path(ana_contact)}/confirm", headers=cara, json={"matches": True}).status_code == 404
    assert first.post(f"{path(ben_contact)}/join", headers=cara, json={"code": code}).status_code == 404
    assert first.delete(path(ana_contact), headers=cara).status_code == 404
    assert first.get(path(cara_contact), headers=cara).json()["state"] == "none"

    ids = {name: response.json()["user"]["id"] for name, response in
           (("ana", ana_user), ("ben", ben_user), ("cara", cara_user))}
    with app_engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM contact_verifications")) == 0
        for name, visible in (("ana", 1), ("ben", 1), ("cara", 0)):
            scoped(connection, ids[name])
            assert connection.scalar(text("SELECT count(*) FROM contact_verifications")) == visible

    attacks = (
        # Confirming or joining directly, without the functions.
        (ids["ben"], "UPDATE contact_verifications SET responder_confirmed_at = now(), initiator_confirmed_at = now()"),
        # Starting a check for someone else's contact, or pre-joined.
        (ids["cara"], f"INSERT INTO contact_verifications (initiator_user_id, initiator_contact_id, code_hash, expires_at) "
                      f"VALUES ('{ids['cara']}', '{ana_contact}', repeat('a', 64), now() + interval '10 minutes')"),
        (ids["cara"], f"INSERT INTO contact_verifications (initiator_user_id, initiator_contact_id, code_hash, expires_at, "
                      f"responder_user_id, responder_contact_id, responder_nonce) VALUES ('{ids['cara']}', '{cara_contact}', "
                      f"repeat('b', 64), now() + interval '10 minutes', '{ids['ana']}', '{ana_contact}', repeat('c', 64))"),
        # Marking another account's contact as verified.
        (ids["cara"], f"UPDATE trusted_contacts SET verification_status = 'mutually_verified' WHERE id = '{ana_contact}' "
                      f"RETURNING id"),
    )
    for user, statement in attacks:
        with app_engine.connect() as connection:
            scoped(connection, user)
            try:
                result = connection.execute(text(statement))
                assert result.returns_rows and result.all() == [], statement  # RLS hides the row
            except (ProgrammingError, DBAPIError):
                pass

    with app_engine.connect() as connection:
        scoped(connection, ids["cara"])
        assert connection.execute(text(
            "SELECT * FROM medusa_contact_verification_confirm("
            "(SELECT id FROM contact_verifications LIMIT 1), true)"
        )).scalar() == "missing"
        connection.rollback()
    assert first.get(path(ana_contact), headers=ana).json()["state"] == "compare"


def test_sessions_cannot_outlive_thirty_minutes(clients, migrator_engine):  # noqa: F811
    first, _, identity = clients
    ana = bearer(register(first, identity()))
    contact = add_contact(first, ana, "Fictional Ben")
    with migrator_engine.connect() as connection:
        user_id = connection.scalar(text("SELECT owner_user_id FROM trusted_contacts WHERE id = :id"), {"id": contact})
        with pytest.raises(Exception):
            connection.execute(text(
                "INSERT INTO contact_verifications (initiator_user_id, initiator_contact_id, code_hash, expires_at) "
                "VALUES (:user, :contact, repeat('d', 64), now() + interval '2 hours')"
            ), {"user": user_id, "contact": contact})
