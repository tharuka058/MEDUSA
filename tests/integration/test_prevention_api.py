"""Phase 7 acceptance checks with fictional users and references."""

from test_evidence_api import grant, incident, make_case, metadata
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def test_audit_assessment_and_academy_progress_are_private(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    foreign = bearer(register(second, identity()))
    audit, assessment = f"{BASE}/prevention/audit", f"{BASE}/prevention/assessment"
    dashboard = f"{BASE}/dashboard"
    assert first.get(audit).status_code == 401
    guide = first.get(audit, headers=owner).json()
    assert len(guide["checklist"]) == 11
    assert all(row["source_url"].startswith("https://") and row["verified_on"] for row in guide["guides"])
    assert first.patch(audit, headers=owner, json={"actions": {"unlisted": "done"}}).status_code == 400
    assert first.patch(audit, headers=owner, json={"actions": {"location": "concern", "security": "done"}}).status_code == 200
    assert first.patch(assessment, headers=owner, json={"counts": {"email": 1}, "approved": False}).status_code == 400
    assert first.patch(assessment, headers=owner, json={"counts": {"email": 1}, "approved": True,
                                                       "text": "fictional@example.org"}).status_code == 400
    assert first.patch(assessment, headers=owner, json={"counts": {"email": 1}, "approved": True}).status_code == 200
    assert first.get(assessment, headers=owner).json() == {"counts": {"email": 1}}
    assert second.get(assessment, headers=foreign).json() == {"counts": {}}
    assert second.get(audit, headers=foreign).json()["actions"] == {}

    for language in ("en", "si", "ta"):
        lessons = first.get(f"{BASE}/academy/lessons?language={language}", headers=owner).json()["items"]
        assert len(lessons) == 11
        assert all(item["translation_review_required"] == (language != "en") for item in lessons)
        assert all("answer" not in question for item in lessons for question in item["questions"])
    quiz = f"{BASE}/academy/lessons/harassment/quiz?language=si"
    assert first.post(quiz, headers=owner, json={"answers": [0]}).status_code == 400
    attempt = first.post(quiz, headers=owner, json={"answers": [0, 1]}).json()
    assert attempt["score"] == 2 and attempt["progress"]["completed"]
    retry = first.post(quiz, headers=owner, json={"answers": [1, 0]}).json()
    assert retry["score"] == 0 and retry["progress"]["best_score"] == 2
    assert first.get(dashboard, headers=owner).json()["privacy_actions"] == 1
    assert first.get(dashboard, headers=owner).json()["academy_completed"] == 1
    assert second.get(f"{BASE}/academy/progress", headers=foreign).json()["items"] == {}
    assert second.get(dashboard, headers=foreign).json()["academy_completed"] == 0


def test_exposure_references_status_deletion_and_dashboard(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    foreign = bearer(register(second, identity()))
    case = make_case(first, owner)
    sibling = make_case(first, owner)
    grant(first, owner, case)
    fictional_evidence = metadata()
    assert first.post(f"{case}/evidence", headers=owner, json=fictional_evidence).status_code == 201
    incident(first, owner, case)
    assert first.patch(f"{case}/recovery", headers=owner, json={"checklist": {"sessions": True}}).status_code == 200
    endpoint = f"{case}/exposure"
    data = {"url": "https://example.org/fictional-post", "location_label": "Fictional post reference",
            "evidence_id": fictional_evidence["id"], "approved": True}
    for unsafe in ("https://user@example.org/post", "https://example.org/post?token=fictional", "file:///fixture.txt"):
        assert first.post(endpoint, headers=owner, json={**data, "url": unsafe}).status_code == 400
    assert first.post(f"{sibling}/exposure", headers=owner, json=data).status_code == 404
    assert second.get(endpoint, headers=foreign).status_code == 404
    result = first.post(endpoint, headers=owner, json=data)
    assert result.status_code == 201, result.text
    row = f"{endpoint}/{result.json()['id']}"
    assert second.patch(row, headers=foreign, json=data).status_code == 404
    changed = first.patch(row, headers=owner, json={**data, "reporting_status": "request_sent",
                                                   "removal_status": "reported_removed"})
    assert changed.status_code == 200, changed.text
    assert first.get(endpoint, headers=owner).json()["items"][0]["removal_status"] == "reported_removed"
    summary = first.get(f"{BASE}/dashboard", headers=owner).json()
    assert (summary["cases"], summary["incidents"], summary["evidence_metadata"], summary["recovery_actions"]) == (2, 1, 1, 1)
    assert second.get(f"{BASE}/dashboard", headers=foreign).json()["cases"] == 0
    assert first.delete(f"{case}/evidence/{fictional_evidence['id']}", headers=owner).status_code == 204
    assert first.get(endpoint, headers=owner).json()["items"][0]["evidence_available"] is False
    assert first.delete(row, headers=owner).status_code == 204
    assert first.get(endpoint, headers=owner).json()["items"] == []
