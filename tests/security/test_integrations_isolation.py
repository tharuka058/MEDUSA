"""IDOR checks for the Integrations endpoints using two fictional accounts."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from app.api.v1 import analysis  # noqa: E402
from test_evidence_api import grant  # noqa: E402
from test_phase_one_api import BASE, bearer, clients, register  # noqa: E402,F401


class External:
    name = "openai"
    version = "fictional-test"


def test_integration_status_and_switches_stay_within_one_account(clients, monkeypatch):  # noqa: F811
    first, second, identity = clients
    monkeypatch.setattr(analysis, "provider", External)
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    case = first.post(f"{BASE}/cases", headers=owner, json={"title": "Owner sync case", "storage_mode": "metadata_sync"}).json()["id"]
    grant(first, owner, f"{BASE}/cases/{case}")
    assert first.put(f"{BASE}/integrations/external-ai", headers=owner, json={"enabled": True}).status_code == 200

    seen = second.get(f"{BASE}/integrations", headers=other).json()
    assert seen["metadata_sync"]["cases"] == []
    assert seen["external_ai"]["enabled"] is False and seen["external_ai"]["active_consents"] == []
    assert "Owner sync case" not in str(seen)

    # Another account cannot turn off this account's case, and its global switches leave it untouched.
    foreign = second.post(f"{BASE}/integrations/metadata-sync/disable", headers=other, json={"case_id": case})
    assert foreign.status_code == 404
    assert second.post(f"{BASE}/integrations/metadata-sync/disable", headers=other, json={}).json() == {
        "cases_updated": 0, "consents_revoked": 0,
    }
    assert second.put(f"{BASE}/integrations/external-ai", headers=other, json={"enabled": False}).json()["consents_revoked"] == 0

    mine = first.get(f"{BASE}/integrations", headers=owner).json()
    assert mine["external_ai"]["enabled"] is True and len(mine["external_ai"]["active_consents"]) == 1
    assert mine["metadata_sync"]["cases"][0]["enabled"] is True
