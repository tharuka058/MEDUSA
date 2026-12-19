"""Mutual Trusted Circle verification between two fictional accounts."""

from hashlib import sha256

from sqlalchemy import text

from app.api.v1 import trusted_circle
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401

CHANNEL = "v1." + "A" * 24 + "." + "B" * 16 + "." + "C" * 24
OTHER_CHANNEL = "v1." + "D" * 24 + "." + "E" * 16 + "." + "F" * 24


def add_contact(client, headers, alias, channel=""):
    response = client.post(f"{BASE}/trusted-contacts", headers=headers,
                           json={"alias": alias, "contact_channel_ciphertext": channel})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def path(contact):
    return f"{BASE}/trusted-contacts/{contact}/verification"


def contact_status(client, headers, contact):
    rows = client.get(f"{BASE}/trusted-contacts", headers=headers).json()["items"]
    return next(row["verification_status"] for row in rows if row["id"] == contact)


def pair(clients):  # noqa: F811
    first, second, identity = clients
    ana, ben = bearer(register(first, identity())), bearer(register(second, identity()))
    return first, second, ana, ben, add_contact(first, ana, "Fictional Ben", CHANNEL), add_contact(second, ben, "Fictional Ana")


def verify(first, second, ana, ben, ana_contact, ben_contact):
    code = first.post(path(ana_contact), headers=ana).json()["invite_code"]
    assert second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": code}).status_code == 200
    assert first.post(f"{path(ana_contact)}/confirm", headers=ana, json={"matches": True}).json() == {"result": "waiting"}
    assert second.post(f"{path(ben_contact)}/confirm", headers=ben, json={"matches": True}).json() == {"result": "verified"}


def test_both_people_compare_the_same_code_before_either_is_verified(clients, migrator_engine):  # noqa: F811
    first, second, ana, ben, ana_contact, ben_contact = pair(clients)
    started = first.post(path(ana_contact), headers=ana)
    assert started.status_code == 201, started.text
    body = started.json()
    code = body["invite_code"]
    assert body["state"] == "waiting_for_join" and body["role"] == "initiator" and body["comparison_code"] is None
    assert len(code) == 11 and code[5] == "-" and not set(code.replace("-", "")) & set("01ILOU")
    with migrator_engine.connect() as connection:
        stored = connection.execute(text("SELECT code_hash, expires_at - created_at AS ttl FROM contact_verifications")).one()
    assert stored.code_hash == sha256(code.replace("-", "").encode()).hexdigest()
    assert stored.ttl.total_seconds() == 15 * 60
    assert first.get(path(ana_contact), headers=ana).json()["state"] == "waiting_for_join"

    # The code is read aloud, so case, spaces and dashes do not matter.
    joined = second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": code.lower().replace("-", " ")})
    assert joined.status_code == 200, joined.text
    shown_to_ben = joined.json()
    assert shown_to_ben["state"] == "compare" and shown_to_ben["role"] == "responder"
    shown_to_ana = first.get(path(ana_contact), headers=ana).json()
    assert shown_to_ana["state"] == "compare"
    assert shown_to_ana["comparison_code"] == shown_to_ben["comparison_code"]
    assert len(shown_to_ana["comparison_code"].replace(" ", "")) == 6

    assert first.post(f"{path(ana_contact)}/confirm", headers=ana, json={"matches": True}).json() == {"result": "waiting"}
    assert first.get(path(ana_contact), headers=ana).json()["state"] == "waiting_for_other"
    assert contact_status(first, ana, ana_contact) == "pending"
    assert second.post(f"{path(ben_contact)}/confirm", headers=ben, json={"matches": True}).json() == {"result": "verified"}

    assert contact_status(first, ana, ana_contact) == contact_status(second, ben, ben_contact) == "mutually_verified"
    assert first.get(path(ana_contact), headers=ana).json() == {"state": "none", "verification_status": "mutually_verified"}
    with migrator_engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM contact_verifications")) == 0  # no lasting link
        events = connection.execute(text(
            "SELECT event_type, resource_id FROM audit_events WHERE event_type LIKE 'trusted_contact.%' "
            "AND event_type NOT IN ('trusted_contact.added', 'trusted_contact.removed') "
            "AND resource_id IN (:a, :b) ORDER BY event_type, resource_id"
        ), {"a": ana_contact, "b": ben_contact}).all()
    assert sorted((event.event_type, str(event.resource_id)) for event in events) == sorted([
        ("trusted_contact.verification_joined", ben_contact),
        ("trusted_contact.verified", ana_contact), ("trusted_contact.verified", ben_contact),
    ])


def test_a_mismatch_leaves_neither_side_verified(clients, migrator_engine):  # noqa: F811
    first, second, ana, ben, ana_contact, ben_contact = pair(clients)
    verify(first, second, ana, ben, ana_contact, ben_contact)
    code = first.post(path(ana_contact), headers=ana).json()["invite_code"]
    second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": code})
    assert second.post(f"{path(ben_contact)}/confirm", headers=ben, json={"matches": True}).json() == {"result": "waiting"}
    assert first.post(f"{path(ana_contact)}/confirm", headers=ana, json={"matches": False}).json() == {"result": "mismatch"}
    assert contact_status(first, ana, ana_contact) == contact_status(second, ben, ben_contact) == "pending"
    assert second.get(path(ben_contact), headers=ben).json()["state"] == "none"
    confirm_late = second.post(f"{path(ben_contact)}/confirm", headers=ben, json={"matches": True})
    assert confirm_late.status_code == 409


def test_bad_used_own_and_expired_codes_get_one_generic_answer(clients, migrator_engine, monkeypatch):  # noqa: F811
    first, second, ana, ben, ana_contact, ben_contact = pair(clients)
    _, _, identity = clients
    cara = bearer(register(first, identity()))
    cara_contact = add_contact(first, cara, "Fictional Ana")
    code = first.post(path(ana_contact), headers=ana).json()["invite_code"]

    answers = [
        second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": "ABCDE-FGHJK"}),  # wrong
        first.post(f"{path(ana_contact)}/join", headers=ana, json={"code": code}),  # own code
    ]
    assert second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": code}).status_code == 200
    answers.append(first.post(f"{path(cara_contact)}/join", headers=cara, json={"code": code}))  # already used
    first.post(path(ana_contact), headers=ana)  # a new check replaces the old one
    fresh = first.post(path(ana_contact), headers=ana).json()["invite_code"]
    with migrator_engine.begin() as connection:
        connection.execute(text("UPDATE contact_verifications SET created_at = now() - interval '20 minutes', "
                                "expires_at = now() - interval '5 minutes'"))
    answers.append(second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": fresh}))  # expired
    for answer in answers:
        assert answer.status_code == 400, answer.text
        assert answer.json()["error"]["code"] == "VERIFICATION_CODE_INVALID"
    assert first.get(path(ana_contact), headers=ana).json()["state"] == "none"

    # Too many rejected codes from one account are refused, even with a valid code.
    monkeypatch.setattr(trusted_circle, "HOURLY_REJECTIONS", 2)
    valid = first.post(path(ana_contact), headers=ana).json()["invite_code"]
    limited = second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": valid})
    assert limited.status_code == 429
    assert second.post(f"{path(ben_contact)}/join", headers=ben, json={"code": "not-a-code!"}).status_code == 400


def test_a_new_channel_cancel_and_reset_require_verifying_again(clients):  # noqa: F811
    first, second, ana, ben, ana_contact, ben_contact = pair(clients)
    verify(first, second, ana, ben, ana_contact, ben_contact)
    renamed = first.patch(f"{BASE}/trusted-contacts/{ana_contact}", headers=ana,
                          json={"alias": "Fictional Benjamin", "contact_channel_ciphertext": CHANNEL})
    assert renamed.json()["verification_status"] == "mutually_verified"
    moved = first.patch(f"{BASE}/trusted-contacts/{ana_contact}", headers=ana,
                        json={"alias": "Fictional Benjamin", "contact_channel_ciphertext": OTHER_CHANNEL})
    assert moved.json()["verification_status"] == "pending"
    forged = first.patch(f"{BASE}/trusted-contacts/{ana_contact}", headers=ana,
                         json={"alias": "Fictional Ben", "verification_status": "mutually_verified"})
    assert forged.status_code == 400

    assert contact_status(second, ben, ben_contact) == "mutually_verified"
    assert second.post(f"{path(ben_contact)}/reset", headers=ben).json() == {"verification_status": "pending"}
    assert contact_status(second, ben, ben_contact) == "pending"

    first.post(path(ana_contact), headers=ana)
    assert first.delete(path(ana_contact), headers=ana).status_code == 204
    assert first.get(path(ana_contact), headers=ana).json()["state"] == "none"
    removed = first.delete(f"{BASE}/trusted-contacts/{ana_contact}", headers=ana)
    assert removed.status_code == 204
