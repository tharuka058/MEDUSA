"""IDOR and RLS checks for the cross-case Incident Log using two fictional accounts."""

from pathlib import Path
import sys

from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from test_phase_one_api import BASE, bearer, clients, register  # noqa: E402,F401


def test_incident_log_never_returns_another_accounts_incidents(clients, app_engine):  # noqa: F811
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    other_case = second.post(f"{BASE}/cases", headers=other, json={"title": "Second fictional case"}).json()["id"]
    hidden = second.post(f"{BASE}/cases/{other_case}/incidents", headers=other, json={
        "title": "Second account fictional incident", "incident_type": "threat",
    }).json()["id"]
    mine = first.post(f"{BASE}/cases", headers=owner, json={"title": "Owner fictional case"}).json()["id"]
    first.post(f"{BASE}/cases/{mine}/incidents", headers=owner, json={"title": "Owner incident", "incident_type": "other"})

    listed = first.get(f"{BASE}/incidents", headers=owner).json()
    assert hidden not in {item["id"] for item in listed["items"]}
    assert "threat" not in listed["incident_types"]
    assert "Second account" not in str(listed)
    assert first.get(f"{BASE}/incidents?search=Second", headers=owner).json()["items"] == []

    # A foreign case filter behaves like an unknown case, not an empty owned list.
    foreign = first.get(f"{BASE}/incidents?case_id={other_case}", headers=owner)
    assert foreign.status_code == 404
    assert "Second" not in foreign.text
    assert first.get(f"{BASE}/incidents?incident_type=threat", headers=owner).json()["items"] == []

    owner_id = first.get(f"{BASE}/users/me", headers=owner).json()["id"]
    with app_engine.connect() as connection:
        connection.execute(text("SELECT set_config('app.current_user_id', :id, true)"), {"id": owner_id})
        # RLS hides the other account's row even without the application owner filter.
        assert connection.scalar(text("SELECT count(*) FROM incidents WHERE id = :id"), {"id": hidden}) == 0
