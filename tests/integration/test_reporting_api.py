"""Exercise the dossier review and private support APIs against PostgreSQL."""

import asyncio
from hashlib import sha256

import pytest

from medusa_ai import dossier
from test_evidence_api import grant, incident, make_case, metadata
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def test_report_selection_review_export_and_stale_evidence(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    case = make_case(first, owner)
    sibling = make_case(first, owner)
    item = metadata()
    assert first.post(f"{case}/evidence", headers=owner, json=item).status_code == 403
    grant(first, owner, case)
    assert first.post(f"{case}/evidence", headers=owner, json=item).status_code == 201
    identifier = incident(first, owner, case)
    selection = {"incident_ids": [identifier], "evidence_ids": [item["id"]]}
    endpoint = f"{case}/reports"
    assert first.post(f"{sibling}/reports", headers=owner, json=selection).status_code == 404
    assert first.post(endpoint, headers=owner, json={**selection, "provider": "fictional"}).status_code == 400
    response = first.post(endpoint, headers=owner, json=selection)
    assert response.status_code == 201, response.text
    report = f"{endpoint}/{response.json()['id']}"
    assert second.get(report, headers=other).status_code == 404
    assert second.delete(report, headers=other).status_code == 404
    assert first.patch(report, headers=owner, json={**selection, "template": "threats"}).status_code == 200
    preview = first.get(f"{report}/draft", headers=owner)
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["draft"]["incidents"][0]["id"] == identifier
    assert body["draft"]["incidents"][0]["title"] is None
    assert body["draft"]["evidence"][0]["sha256"] == item["sha256_hash"]
    assert "Fictional incident" not in preview.text
    review = {"snapshot_digest": body["snapshot_digest"], "limitations_acknowledged": True}
    export = {**review, "manifest_sha256": sha256(b"fictional manifest").hexdigest()}
    assert first.post(f"{report}/export", headers=owner, json=export).status_code == 409
    assert first.post(f"{report}/review", headers=owner, json=review).status_code == 200
    assert first.post(f"{report}/export", headers=owner, json={**export, "attachment": "fictional raw evidence"}).status_code == 400
    assert first.post(f"{report}/export", headers=owner, json=export).json()["status"] == "exported"
    assert first.delete(f"{case}/evidence/{item['id']}", headers=owner).status_code == 204
    assert first.get(f"{report}/draft", headers=owner).status_code == 409
    assert first.post(f"{report}/export", headers=owner, json=export).status_code == 409
    assert first.patch(report, headers=owner, json={"incident_ids": [identifier]}).status_code == 200
    assert first.delete(report, headers=owner).status_code == 204


def test_recovery_contacts_and_directory(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    case = make_case(first, owner)
    recovery = f"{case}/recovery"
    plan = {"checklist": {"sessions": True}, "next_step": "Review fictional sessions", "reminder_at": "2026-12-31T13:00:00Z"}
    assert first.patch(recovery, headers=owner, json=plan).status_code == 200
    saved = first.get(recovery, headers=owner).json()
    assert saved["checklist"]["sessions"] is True
    assert saved["next_step"] == plan["next_step"]
    assert saved["reminder_at"] == plan["reminder_at"]
    assert second.get(recovery, headers=other).status_code == 404
    contacts = f"{BASE}/trusted-contacts"
    assert first.post(contacts, headers=owner, json={"alias": "Fictional", "contact_channel_ciphertext": "plain address"}).status_code == 400
    created = first.post(contacts, headers=owner, json={"alias": "Fictional contact"})
    assert created.status_code == 201, created.text
    contact = f"{contacts}/{created.json()['id']}"
    assert first.patch(contact, headers=owner, json={"alias": "Fictional helper", "share_scope": {"case_summary": True}}).status_code == 200
    assert first.get(contacts, headers=owner).json()["items"][0]["alias"] == "Fictional helper"
    assert second.get(contacts, headers=other).json()["items"] == []
    assert second.delete(contact, headers=other).status_code == 404
    assert first.delete(contact, headers=owner).status_code == 204
    resources = first.get(f"{BASE}/resources").json()["items"]
    assert {row["slug"] for row in resources} >= {"cert", "police", "facebook", "instagram", "whatsapp", "tiktok", "telegram"}
    assert all(row["url"].startswith("https://") and row["last_verified"] and row["limitations"] for row in resources)


def test_draft_timeout_fails_closed(clients, monkeypatch):
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    case = make_case(client, owner)
    identifier = incident(client, owner, case)
    response = client.post(f"{case}/reports", headers=owner, json={"incident_ids": [identifier]})
    assert response.status_code == 201, response.text

    async def timeout(*_args, **_kwargs):
        raise TimeoutError

    from app.api.v1 import reporting
    assert reporting.prepare_dossier is dossier.prepare_dossier
    monkeypatch.setattr(reporting, "prepare_dossier", timeout)
    draft = client.get(f"{case}/reports/{response.json()['id']}/draft", headers=owner)
    assert draft.status_code == 503
    assert draft.json()["error"]["code"] == "DRAFT_UNAVAILABLE"


def test_workflow_only_emits_allowlisted_facts():
    row = {"case_id": "fictional-case", "owner": "fictional-owner"}
    scope = {"owner": row["owner"], "case_id": row["case_id"]}
    source = {**row, "case_title": "Fictional private title", "template": "general", "include_titles": False,
              "incidents": [
                  {**row, "id": "second", "title": "Private label", "type": "test", "occurred_at": None,
                   "timestamp_source": "unknown", "raw_excerpt": "Fictional private excerpt"},
                  {**row, "id": "first", "title": "Private label", "type": "test",
                   "occurred_at": "2026-01-01T00:00:00Z", "timestamp_source": "user_reported"},
              ], "evidence": [], "findings": [], "relationships": []}

    async def load():
        return source

    draft = asyncio.run(dossier.prepare_dossier(load, **scope))
    assert [item["id"] for item in draft["incidents"]] == ["first", "second"]
    assert draft["incidents"][1]["occurred_at"] is None
    assert "Private" not in repr(draft) and "raw_excerpt" not in repr(draft)
    assert dossier.digest(draft) == dossier.digest({**draft, "generated_at": "later"})
    source["incidents"][0]["owner"] = "another-fictional-owner"
    with pytest.raises(PermissionError):
        asyncio.run(dossier.prepare_dossier(load, **scope))
