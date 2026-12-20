from sqlalchemy import text

from app.api.v1 import analysis
from medusa_ai.text import fingerprint

from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def case(client, headers):
    response = client.post(f"{BASE}/cases", headers=headers, json={"title": "Fictional analysis"})
    assert response.status_code == 201
    return response.json()["id"]


def consent(client, headers, case_id, provider, policy="test-v1"):
    response = client.post(f"{BASE}/consent", headers=headers, json={
        "case_id": case_id, "scope": "ai_text_analysis", "purpose": "Fictional test",
        "provider_disclosed": provider, "granted": True, "policy_version": policy,
    })
    assert response.status_code == 201
    return response.json()["id"]


def test_local_review_is_owner_scoped_and_does_not_store_message(clients, migrator_engine):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    case_id = case(first, owner)
    endpoint = f"{BASE}/cases/{case_id}/ai-runs"
    receipt = consent(first, owner, case_id, "local_rules")
    message = "I will hurt you."
    response = first.post(endpoint, headers=owner, json={"consent_receipt_id": receipt, "approved_excerpt": message})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["status"] == "completed"
    assert result["findings"]["findings"][0]["quote"] == "I will hurt you"
    path = f"{endpoint}/{result['run_id']}"
    assert second.get(path, headers=other).status_code == 404
    assert second.get(endpoint, headers=other).status_code == 404
    first.post(f"{BASE}/consent/{receipt}/revoke", headers=owner)
    decision = {"decisions": [{"category": "threats", "status": "edited", "replacement_category": "coercion"}]}
    assert second.patch(f"{path}/review", headers=other, json=decision).status_code == 404
    approved = first.patch(f"{path}/review", headers=owner, json=decision)
    assert approved.status_code == 200, approved.text
    assert first.get(path, headers=owner).json()["review"]["decisions"] == decision["decisions"]
    with migrator_engine.connect() as conn:
        saved = conn.scalar(text("SELECT findings_json FROM ai_analysis_runs WHERE id = :id"), {"id": result["run_id"]})
    assert "quote" not in saved["findings"][0]
    assert message not in str(saved)


def test_external_requires_preview_active_case_consent_and_redacts(clients, monkeypatch):
    first, _, identity = clients
    owner = bearer(register(first, identity()))
    case_id = case(first, owner)
    endpoint = f"{BASE}/cases/{case_id}/ai-runs"
    calls = []

    class External:
        name = "openai"
        version = "fictional-test"

        async def classify(self, excerpt, language):
            calls.append(excerpt)
            raise TimeoutError()

    monkeypatch.setattr(analysis, "provider", External)
    message = "I will hurt you. Contact @fictional_handle or test@example.org."
    blocked = first.post(f"{endpoint}/preview", headers=owner, json={"approved_excerpt": message})
    assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "EXTERNAL_AI_DISABLED"
    assert first.put(f"{BASE}/integrations/external-ai", headers=owner, json={"enabled": True}).status_code == 200
    preview = first.post(f"{endpoint}/preview", headers=owner, json={"approved_excerpt": message}).json()
    assert "@fictional_handle" not in preview["minimized_excerpt"]
    data = {"provider": "openai", "approved_excerpt": message, "consent_receipt_id": consent(first, owner, case_id, "openai")}
    assert first.post(endpoint, headers=owner, json=data).status_code == 400
    data["preview_digest"] = fingerprint(preview["minimized_excerpt"])
    assert first.post(endpoint, headers=owner, json={**data, "approved_excerpt": message + " Changed."}).status_code == 400
    first.post(f"{BASE}/consent/{data['consent_receipt_id']}/revoke", headers=owner)
    assert first.post(endpoint, headers=owner, json=data).status_code == 403
    assert calls == []
    data["consent_receipt_id"] = consent(first, owner, case_id, "openai")
    response = first.post(endpoint, headers=owner, json=data)
    assert response.status_code == 200, response.text
    assert calls == [preview["minimized_excerpt"]]
    assert response.json()["findings"]["source"] == "local_rules"
    assert response.json()["findings"]["fallback_reason"] == "classifier_unavailable"


def test_quick_check_requires_owned_caseless_consent_and_creates_no_run(clients, migrator_engine):
    first, second, identity = clients
    account = register(first, identity()).json()
    owner = {"Authorization": f"Bearer {account['access_token']}"}
    other = bearer(register(second, identity()))
    case_id = case(first, owner)
    receipt = consent(first, owner, None, "local_rules", "quick-check-v1")
    endpoint = f"{BASE}/analysis/quick-check"
    data = {"approved_excerpt": "I will hurt you. Contact @fictional_handle.", "consent_receipt_id": receipt}
    assert first.post(endpoint, json=data).status_code == 401
    assert second.post(endpoint, headers=other, json=data).status_code == 403
    assert first.post(endpoint, headers=owner, json={**data, "provider": "openai"}).status_code == 400
    case_receipt = consent(first, owner, case_id, "local_rules")
    assert first.post(endpoint, headers=owner, json={**data, "consent_receipt_id": case_receipt}).status_code == 403
    assert first.post(f"{BASE}/cases/{case_id}/ai-runs", headers=owner, json=data).status_code == 403
    checked = first.post(endpoint, headers=owner, json=data)
    assert checked.status_code == 200
    assert checked.json()["findings"][0]["quote"] == "I will hurt you"
    assert "@fictional_handle" not in checked.text
    with migrator_engine.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM ai_analysis_runs WHERE owner_user_id = :owner"),
                           {"owner": account["user"]["id"]}) == 0
    first.post(f"{BASE}/consent/{receipt}/revoke", headers=owner)
    assert first.post(endpoint, headers=owner, json=data).status_code == 403
