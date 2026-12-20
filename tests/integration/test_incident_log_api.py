"""Cross-case Incident Log: filters, ordering, linked counts and validation with fictional records."""

from test_evidence_api import grant, metadata
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def make_case(client, headers, title):
    response = client.post(f"{BASE}/cases", headers=headers, json={"title": title, "storage_mode": "metadata_sync"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def add(client, headers, case, title, kind, date=None):
    response = client.post(f"{BASE}/cases/{case}/incidents", headers=headers, json={
        "title": title, "incident_type": kind, "occurred_at": date,
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def log(client, headers, query=""):
    response = client.get(f"{BASE}/incidents{query}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_incident_log_orders_filters_and_counts_links(clients):  # noqa: F811
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    case_a = make_case(client, owner, "Fictional case A")
    case_b = make_case(client, owner, "Fictional case B")
    early = add(client, owner, case_a, "Fictional early message", "harassment", "2026-01-02T09:00:00Z")
    late = add(client, owner, case_b, "Fictional later profile", "impersonation", "2026-03-10T09:00:00Z")
    middle = add(client, owner, case_a, "Fictional repeated contact", "unwanted_contact", "2026-02-05T09:00:00Z")
    undated = add(client, owner, case_b, "Fictional undated note", "other")

    body = log(client, owner)
    ids = [item["id"] for item in body["items"]]
    assert ids[0] == undated  # recorded today, after the fictional 2026 dates
    assert ids[1:] == [late, middle, early]
    assert body["incident_types"] == ["harassment", "impersonation", "other", "unwanted_contact"]
    first = next(item for item in body["items"] if item["id"] == early)
    assert first["case_title"] == "Fictional case A" and first["case_code"].startswith("MD-")
    assert first["dated"] is True and first["linked_evidence"] == 0
    assert first["relationships"] == {"confirmed": 0, "suggested": 0}
    assert next(item for item in body["items"] if item["id"] == undated)["dated"] is False

    assert [item["id"] for item in log(client, owner, "?order=oldest")["items"]][:3] == [early, middle, late]
    assert [item["id"] for item in log(client, owner, f"?case_id={case_a}")["items"]] == [middle, early]
    assert [item["id"] for item in log(client, owner, "?incident_type=impersonation")["items"]] == [late]
    assert [item["id"] for item in log(client, owner, "?search=REPEATED")["items"]] == [middle]
    assert log(client, owner, "?search=%25")["items"] == []
    window = "?occurred_from=2026-01-15T00:00:00Z&occurred_to=2026-03-01T00:00:00Z"
    assert [item["id"] for item in log(client, owner, window)["items"]] == [middle]

    patched = client.patch(f"{BASE}/cases/{case_a}/incidents/{early}", headers=owner, json={"review_status": "reviewed"})
    assert patched.status_code == 200
    assert [item["id"] for item in log(client, owner, "?review_status=reviewed")["items"]] == [early]
    assert len(log(client, owner, "?review_status=open")["items"]) == 3

    grant(client, owner, f"{BASE}/cases/{case_a}")
    item = metadata()
    assert client.post(f"{BASE}/cases/{case_a}/evidence", headers=owner, json=item).status_code == 201
    linked = client.post(f"{BASE}/cases/{case_a}/incidents/{early}/evidence/{item['id']}", headers=owner)
    assert linked.status_code == 204
    edge = client.post(f"{BASE}/cases/{case_a}/relationships", headers=owner, json={
        "source_incident_id": early, "target_incident_id": middle, "explanation": "Fictional link",
    })
    assert edge.status_code == 201, edge.text
    rows = {row["id"]: row for row in log(client, owner, f"?case_id={case_a}")["items"]}
    assert rows[early]["linked_evidence"] == 1
    assert sum(rows[early]["relationships"].values()) == 1
    assert sum(rows[middle]["relationships"].values()) == 1
    assert rows[middle]["linked_evidence"] == 0

    paged = log(client, owner, "?limit=2")
    assert len(paged["items"]) == 2 and paged["pagination"]["next_cursor"] == "2"
    rest = log(client, owner, "?limit=2&cursor=2")
    assert len(rest["items"]) == 2 and rest["pagination"]["has_more"] is False


def test_incident_log_rejects_invalid_filters_without_echo(clients):  # noqa: F811
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    for query in (
        "?review_status=deleted", "?incident_type=Bad%20Type", "?order=random", "?occurred_from=2026-01-01",
        "?occurred_from=2026-02-01T00:00:00Z&occurred_to=2026-01-01T00:00:00Z", "?case_id=not-a-uuid",
    ):
        response = client.get(f"{BASE}/incidents{query}", headers=owner)
        assert response.status_code == 400, query
        assert "Bad Type" not in response.text and "random" not in response.text
    assert client.get(f"{BASE}/incidents").status_code == 401
