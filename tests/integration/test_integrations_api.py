"""Integrations: external analysis opt-in, metadata sync off switches and the dispatch gate (fictional data)."""

from sqlalchemy import text

from app.api.v1 import analysis
from medusa_ai.text import fingerprint, minimize
from test_analysis_api import case, consent
from test_evidence_api import grant, metadata
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401

SWITCH = f"{BASE}/integrations/external-ai"


class External:
    name = "openai"
    version = "fictional-test"
    calls: list[str] = []

    async def classify(self, excerpt, language):
        External.calls.append(excerpt)
        raise TimeoutError()


def status(client, headers):
    response = client.get(f"{BASE}/integrations", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_external_analysis_is_off_by_default_and_unavailable_without_configuration(clients):  # noqa: F811
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    body = status(client, owner)["external_ai"]
    assert body == {"available": False, "provider": None, "model": None, "enabled": False, "active_consents": []}
    refused = client.put(SWITCH, headers=owner, json={"enabled": True})
    assert refused.status_code == 409 and refused.json()["error"]["code"] == "INTEGRATION_UNAVAILABLE"
    assert client.get(f"{BASE}/analysis/providers", headers=owner).json() == {"external": None, "external_enabled": False}
    # The preference cannot be flipped through the generic preferences endpoint, which skips revocation.
    assert client.patch(f"{BASE}/users/me/preferences", headers=owner, json={"external_ai_enabled": True}).status_code == 400
    assert client.put(SWITCH, headers=owner, json={"enabled": "yes please"}).status_code == 400
    assert client.get(f"{BASE}/integrations").status_code == 401


def test_turning_external_analysis_off_revokes_every_external_consent(clients, monkeypatch):  # noqa: F811
    client, _, identity = clients
    monkeypatch.setattr(analysis, "provider", External)
    owner = bearer(register(client, identity()))
    case_id = case(client, owner)
    enabled = client.put(SWITCH, headers=owner, json={"enabled": True})
    assert enabled.status_code == 200 and enabled.json() == {"enabled": True, "consents_revoked": 0}
    assert client.put(SWITCH, headers=owner, json={"enabled": True}).status_code == 200  # idempotent, no second receipt
    receipts = client.get(f"{BASE}/consent", headers=owner).json()["items"]
    account = [row for row in receipts if row["case_id"] is None and row["provider_disclosed"] == "openai"]
    assert len(account) == 1 and account[0]["policy_version"] == "external-ai-v1"
    local = consent(client, owner, case_id, "local_rules")
    consent(client, owner, case_id, "openai")

    body = status(client, owner)["external_ai"]
    assert body["available"] is True and body["enabled"] is True and body["model"] == "fictional-test"
    assert {row["case_id"] for row in body["active_consents"]} == {None, case_id}
    assert next(row for row in body["active_consents"] if row["case_id"] == case_id)["case_title"] == "Fictional analysis"

    disabled = client.put(SWITCH, headers=owner, json={"enabled": False})
    assert disabled.json() == {"enabled": False, "consents_revoked": 2}
    after = {row["id"]: row for row in client.get(f"{BASE}/consent", headers=owner).json()["items"]}
    assert after[local]["revoked_at"] is None  # local processing consent is untouched
    assert status(client, owner)["external_ai"]["active_consents"] == []
    endpoint = f"{BASE}/cases/{case_id}/ai-runs"
    message = "Fictional message for a disabled integration."
    blocked = client.post(f"{endpoint}/preview", headers=owner, json={"approved_excerpt": message})
    assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "EXTERNAL_AI_DISABLED"
    run = client.post(endpoint, headers=owner, json={
        "provider": "openai", "approved_excerpt": message, "consent_receipt_id": consent(client, owner, case_id, "openai"),
        "preview_digest": fingerprint(minimize(message)),
    })
    assert run.status_code == 403 and run.json()["error"]["code"] == "EXTERNAL_AI_DISABLED"


def test_withdrawing_the_opt_in_receipt_turns_external_analysis_off(clients, monkeypatch):  # noqa: F811
    client, _, identity = clients
    monkeypatch.setattr(analysis, "provider", External)
    owner = bearer(register(client, identity()))
    case_id = case(client, owner)
    assert client.put(SWITCH, headers=owner, json={"enabled": True}).status_code == 200
    # A case-less OpenAI receipt with another policy version is not an opt-in.
    client.post(f"{BASE}/consent", headers=owner, json={
        "scope": "ai_text_analysis", "purpose": "Fictional", "provider_disclosed": "openai",
        "granted": True, "policy_version": "other-v1",
    })
    receipts = client.get(f"{BASE}/consent", headers=owner).json()["items"]
    account = next(row for row in receipts if row["policy_version"] == "external-ai-v1")
    assert client.post(f"{BASE}/consent/{account['id']}/revoke", headers=owner).status_code == 200
    assert status(client, owner)["external_ai"]["enabled"] is False
    blocked = client.post(f"{BASE}/cases/{case_id}/ai-runs/preview", headers=owner, json={"approved_excerpt": "Fictional"})
    assert blocked.status_code == 403


def test_opt_out_during_a_run_blocks_the_external_dispatch(clients, monkeypatch, migrator_engine):  # noqa: F811
    client, _, identity = clients
    monkeypatch.setattr(analysis, "provider", External)
    External.calls = []
    owner = bearer(register(client, identity()))
    user_id = client.get(f"{BASE}/users/me", headers=owner).json()["id"]
    case_id = case(client, owner)
    assert client.put(SWITCH, headers=owner, json={"enabled": True}).status_code == 200
    original = analysis.analyze

    async def opt_out_first(*args, **kwargs):
        # Simulates withdrawing only the account opt-in in another tab after admission; the case consent remains.
        with migrator_engine.begin() as connection:
            connection.execute(text(
                "UPDATE consent_receipts SET revoked_at = now() "
                "WHERE user_id = :id AND case_id IS NULL AND provider_disclosed = 'openai'"
            ), {"id": user_id})
        return await original(*args, **kwargs)

    monkeypatch.setattr(analysis, "analyze", opt_out_first)
    message = "Fictional message that must stay on the server."
    response = client.post(f"{BASE}/cases/{case_id}/ai-runs", headers=owner, json={
        "provider": "openai", "approved_excerpt": message, "consent_receipt_id": consent(client, owner, case_id, "openai"),
        "preview_digest": fingerprint(minimize(message)),
    })
    assert response.status_code == 200, response.text
    assert External.calls == []
    assert response.json()["status"] == "cancelled"


def test_metadata_sync_can_be_turned_off_per_case_or_everywhere(clients):  # noqa: F811
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    ids = []
    for title in ("Fictional sync case A", "Fictional sync case B"):
        created = client.post(f"{BASE}/cases", headers=owner, json={"title": title, "storage_mode": "metadata_sync"})
        ids.append(created.json()["id"])
        grant(client, owner, f"{BASE}/cases/{ids[-1]}")
    quiet = client.post(f"{BASE}/cases", headers=owner, json={"title": "Fictional local case"}).json()["id"]
    item = metadata()
    assert client.post(f"{BASE}/cases/{ids[0]}/evidence", headers=owner, json=item).status_code == 201

    rows = {row["case_id"]: row for row in status(client, owner)["metadata_sync"]["cases"]}
    assert rows[ids[0]]["enabled"] and rows[ids[0]]["synced_references"] == 1 and rows[ids[0]]["consent_granted_at"]
    assert rows[ids[1]]["enabled"] and rows[ids[1]]["synced_references"] == 0
    assert rows[quiet]["enabled"] is False and rows[quiet]["consent_granted_at"] is None

    one = client.post(f"{BASE}/integrations/metadata-sync/disable", headers=owner, json={"case_id": ids[0]})
    assert one.json() == {"cases_updated": 1, "consents_revoked": 1}
    rows = {row["case_id"]: row for row in status(client, owner)["metadata_sync"]["cases"]}
    assert rows[ids[0]]["enabled"] is False and rows[ids[0]]["storage_mode"] == "device_only"
    assert rows[ids[0]]["synced_references"] == 1  # existing references stay until removed in the vault
    assert rows[ids[1]]["enabled"] is True
    assert client.post(f"{BASE}/cases/{ids[0]}/evidence", headers=owner, json=metadata()).status_code == 403

    everything = client.post(f"{BASE}/integrations/metadata-sync/disable", headers=owner, json={})
    assert everything.json() == {"cases_updated": 1, "consents_revoked": 1}
    assert not any(row["enabled"] for row in status(client, owner)["metadata_sync"]["cases"])
    assert client.post(f"{BASE}/cases/{ids[1]}/evidence", headers=owner, json=metadata()).status_code == 403
    assert client.post(f"{BASE}/integrations/metadata-sync/disable", headers=owner, json={"case_id": "nope"}).status_code == 400
