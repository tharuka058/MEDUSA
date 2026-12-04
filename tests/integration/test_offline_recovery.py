"""Owner-scoped optimistic synchronization for recovery drafts."""

from test_evidence_api import make_case
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def test_recovery_draft_is_idempotent_conflict_aware_and_owner_scoped(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    foreign = bearer(register(second, identity()))
    case = make_case(first, owner)
    path = f"{case}/recovery-draft"
    assert second.get(path, headers=foreign).status_code == 404
    baseline = first.get(path, headers=owner).json()["baseline"]
    draft = {"baseline": baseline, "checklist": {"sessions": True}, "next_step": "Fictional first draft"}
    saved = first.patch(path, headers=owner, json=draft)
    assert saved.status_code == 200, saved.text
    assert saved.json()["plan"]["checklist"]["sessions"]
    assert first.patch(path, headers=owner, json=draft).json() == saved.json()
    assert second.patch(path, headers=foreign, json=draft).status_code == 404
    assert first.patch(path, headers=owner, json={**draft, "next_step": "Fictional stale draft"}).status_code == 409
    assert first.patch(f"{case}/recovery", headers=owner, json={
        "next_step": "Fictional server plan", "reminder_at": "2035-01-01T00:00:00Z",
    }).status_code == 200
    snapshot = first.get(path, headers=owner).json()
    updated = first.patch(path, headers=owner, json={**draft, "baseline": snapshot["baseline"]})
    assert updated.status_code == 200
    assert updated.json()["plan"]["reminder_at"] == "2035-01-01T00:00:00Z"
    lessons = first.get(f"{BASE}/academy/public-lessons?language=ta").json()["items"]
    assert len(lessons) == 11 and all("answer" not in item for row in lessons for item in row["questions"])
