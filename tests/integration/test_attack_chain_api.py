from sqlalchemy import text

from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def new_case(client, user, title="Fictional graph case"):
    response = client.post(f"{BASE}/cases", headers=user, json={"title": title})
    assert response.status_code == 201
    return response.json()["id"]


def create_incident(client, user, case, title, kind, date=None):
    response = client.post(f"{BASE}/cases/{case}/incidents", headers=user, json={
        "title": title, "incident_type": kind, "occurred_at": date, "platform": "Fictional chat",
    })
    assert response.status_code == 201
    return response.json()["id"]


def test_graph_ownership_manual_reviews_and_stale_records(clients, migrator_engine):
    one, two, identity = clients
    owner = bearer(register(one, identity()))
    other = bearer(register(two, identity()))
    case = new_case(one, owner)
    sibling = new_case(one, owner, "Fictional sibling case")
    base = f"{BASE}/cases/{case}"
    first = create_incident(one, owner, case, "Recorded unwanted contact", "unwanted_contact", "2026-01-01T12:00:00Z")
    second = create_incident(one, owner, case, "Reported identity misuse", "identity_misuse", "2026-01-04T12:00:00Z")
    unrelated = create_incident(one, owner, case, "Fictional unrelated memo", "other")
    outside = create_incident(one, owner, sibling, "Unrelated case", "other")
    assert one.get(f"{base}/graph").status_code == 401
    assert two.get(f"{base}/graph", headers=other).status_code == 404
    assert two.post(f"{base}/attack-chain", headers=other).status_code == 404
    for reference in (first, second, outside):
        response = one.post(f"{base}/entities", headers=owner, json={
            "incident_id": reference, "entity_type": "handle", "identifier": "@fictional_observation",
        })
        if reference == outside:
            assert response.status_code == 404
        else:
            assert response.status_code == 201, response.text
            assert "@fictional_observation" not in response.text
    crossed = {"source_incident_id": first, "target_incident_id": outside, "explanation": "Fictional"}
    assert one.post(f"{base}/relationships", headers=owner, json=crossed).status_code == 404
    manual = {**crossed, "target_incident_id": unrelated}
    assert one.post(f"{base}/relationships", headers=owner, json=manual).status_code == 201
    assert one.post(f"{base}/relationships", headers=owner, json=manual).status_code == 409

    response = one.post(f"{base}/attack-chain", headers=owner)
    assert response.status_code == 200, response.text
    assert response.json()["added_relationships"] == 1
    graph = one.get(f"{base}/graph", headers=owner).json()
    edge = next(edge for edge in graph["relationships"] if edge["provenance_source"] == "rule_engine")
    path = f"{base}/relationships/{edge['id']}"
    assert two.patch(path, headers=other, json={"confirmation_state": "confirmed"}).status_code == 404
    assert one.patch(path, headers=owner, json={"confirmation_state": "confirmed"}).json()["reviewed_at"]
    assert one.patch(path, headers=owner, json={"confirmation_state": "rejected"}).json()["confirmation_state"] == "rejected"
    assert one.post(f"{base}/attack-chain", headers=owner).json()["added_relationships"] == 0
    assert one.delete(path, headers=owner).status_code == 204
    assert one.post(f"{base}/attack-chain", headers=owner).json()["added_relationships"] == 0
    manual_graph = one.get(f"{base}/graph", headers=owner).json()
    assert [edge["relationship_type"] for edge in manual_graph["relationships"]] == ["explicit_user_confirmed"]
    assert one.delete(f"{base}/incidents/{first}", headers=owner).status_code == 204
    assert not one.get(f"{base}/graph", headers=owner).json()["relationships"]
    with migrator_engine.connect() as connection:
        rows = connection.execute(text("SELECT display_label FROM digital_entities WHERE case_id = :case"), {"case": case}).scalars().all()
    assert rows == ["Reported handle"]


def test_confirmed_incident_analysis_drives_concerns_and_alerts(clients):
    one, two, identity = clients
    owner = bearer(register(one, identity()))
    other = bearer(register(two, identity()))
    case = new_case(one, owner)
    base = f"{BASE}/cases/{case}"
    incident = create_incident(one, owner, case, "Fictional message", "other")
    receipt = one.post(f"{BASE}/consent", headers=owner, json={
        "case_id": case, "scope": "ai_text_analysis", "purpose": "Fictional test",
        "provider_disclosed": "local_rules", "granted": True, "policy_version": "test-v1",
    }).json()["id"]
    analyzed = one.post(f"{base}/ai-runs", headers=owner, json={
        "approved_excerpt": "Pay me or I will post the recording.", "incident_id": incident, "consent_receipt_id": receipt,
    })
    assert analyzed.status_code == 200, analyzed.text
    assert not one.post(f"{base}/attack-chain", headers=owner).json()["concerns"]
    reviewed = one.patch(f"{base}/ai-runs/{analyzed.json()['run_id']}/review", headers=owner, json={
        "decisions": [{"category": "blackmail", "status": "accepted"}, {"category": "coercion", "status": "rejected"}],
    })
    assert reviewed.status_code == 200, reviewed.text
    generated = one.post(f"{base}/attack-chain", headers=owner).json()["concerns"]
    assert generated[0]["incident_ids"] == [incident]
    assert generated[0]["analysis_ids"] == [analyzed.json()["run_id"]]
    concern_id = generated[0]["id"]
    assert two.get(f"{base}/safety-alerts", headers=other).status_code == 404
    assert one.get(f"{base}/safety-alerts", headers=owner).json()["items"] == [{
        "id": concern_id, "title": "A safety suggestion is available", "status": "unreviewed",
    }]
    assert one.patch(f"{base}/safety-alerts/{concern_id}", headers=owner, json={"status": "acknowledged"}).json()["status"] == "acknowledged"
    assert one.patch(f"{base}/concerns/{concern_id}", headers=owner, json={
        "status": "corrected", "correction": "Fictional clarification",
    }).json()["review_status"] == "corrected"
    rerun = one.post(f"{base}/attack-chain", headers=owner).json()["concerns"][0]
    assert rerun["alert_status"] == "acknowledged" and rerun["correction"] == "Fictional clarification"
    assert one.delete(f"{base}/incidents/{incident}", headers=owner).status_code == 204
    assert one.get(f"{base}/concerns", headers=owner).json()["items"] == []
