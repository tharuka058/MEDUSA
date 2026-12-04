"""Exercise the metadata boundary with two fictional accounts and the restricted DB role."""

from base64 import b64encode
from hashlib import sha256
from uuid import uuid4

from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def make_case(client, headers, storage="metadata_sync"):
    response = client.post(f"{BASE}/cases", headers=headers, json={"title": "Fictional evidence case", "storage_mode": storage})
    assert response.status_code == 201
    return f"{BASE}/cases/{response.json()['id']}"


def grant(client, headers, case, *, granted=True):
    response = client.post(f"{BASE}/consent", headers=headers, json={
        "case_id": case.rsplit("/", 1)[1], "scope": "metadata_sync", "purpose": "Fictional metadata sync",
        "provider_disclosed": "medusa_postgres", "granted": granted, "policy_version": "vault-v1",
    })
    assert response.status_code == 201
    return response.json()["id"]


def metadata():
    identifier = str(uuid4())
    return {
        "id": identifier, "local_vault_key_ref": identifier,
        "modality": "message", "mime_type": "text/plain", "byte_size": 25,
        "sha256_hash": sha256(b"fictional example").hexdigest(),
        "encryption_iv_b64": b64encode(b"0123456789ab").decode(),
        "captured_at": "2026-01-01T12:00:00Z",
    }


def incident(client, headers, case):
    response = client.post(f"{case}/incidents", headers=headers, json={"title": "Fictional incident", "incident_type": "test"})
    assert response.status_code == 201
    return response.json()["id"]


def test_evidence_metadata_consent_idempotency_integrity_and_delete(clients):  # noqa: F811
    client, _, identity = clients
    headers = bearer(register(client, identity()))
    case = make_case(client, headers, "device_only")
    endpoint = f"{case}/evidence"
    item = metadata()
    assert client.post(endpoint, headers=headers, json=item).status_code == 403
    consent = grant(client, headers, case)
    assert client.post(endpoint, headers=headers, json=item).status_code == 403
    assert client.patch(case, headers=headers, json={"storage_mode": "metadata_sync"}).status_code == 200
    first = client.post(endpoint, headers=headers, json=item)
    assert first.status_code == 201, first.text
    assert client.post(endpoint, headers=headers, json=item).json() == first.json()
    detail = f"{endpoint}/{item['id']}"
    assert client.post(endpoint, headers=headers, json={**item, "byte_size": 99}).status_code == 409
    assert client.get(f"{endpoint}?search={item['sha256_hash'][:8]}", headers=headers).json()["items"] == [first.json()]
    assert client.post(f"{detail}/verify", headers=headers, json={"sha256_hash": item["sha256_hash"]}).json() == {"matches": True}
    assert client.post(f"{detail}/verify", headers=headers, json={"sha256_hash": "0" * 64}).json() == {"matches": False}
    assert client.post(f"{BASE}/consent/{consent}/revoke", headers=headers).status_code == 200
    assert client.post(endpoint, headers=headers, json=metadata()).status_code == 403
    assert client.delete(detail, headers=headers).status_code == 204
    assert client.get(detail, headers=headers).status_code == 404


def test_evidence_ownership_and_cross_case_links(clients):  # noqa: F811
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    other = bearer(register(second, identity()))
    case = make_case(first, owner)
    sibling_case = make_case(first, owner)
    other_case = make_case(second, other)
    grant(first, owner, case)
    grant(first, owner, sibling_case)
    grant(second, other, other_case)
    item = metadata()
    assert first.post(f"{case}/evidence", headers=owner, json=item).status_code == 201
    other_item = metadata()
    assert second.post(f"{other_case}/evidence", headers=other, json=other_item).status_code == 201
    local_id = item["id"]
    assert first.get(f"{other_case}/evidence/{other_item['id']}", headers=owner).status_code == 404
    assert second.get(f"{case}/evidence", headers=other).status_code == 404
    assert second.get(f"{case}/evidence/{local_id}", headers=other).status_code == 404
    assert second.delete(f"{case}/evidence/{local_id}", headers=other).status_code == 404
    assert second.post(f"{other_case}/evidence", headers=other, json=item).status_code == 404

    incident_id = incident(first, owner, case)
    sibling_id = incident(first, owner, sibling_case)
    valid = f"{case}/incidents/{incident_id}/evidence/{local_id}"
    assert first.post(f"{case}/incidents/{sibling_id}/evidence/{local_id}", headers=owner).status_code == 404
    assert first.post(f"{sibling_case}/incidents/{sibling_id}/evidence/{local_id}", headers=owner).status_code == 404
    assert second.post(valid, headers=other).status_code == 404
    assert first.post(valid, headers=owner).status_code == 204
    assert first.post(valid, headers=owner).status_code == 204
    assert first.get(f"{case}/evidence/{local_id}", headers=owner).json()["incident_ids"] == [incident_id]
    assert first.get(f"{case}/incidents/{incident_id}/evidence", headers=owner).json()["items"][0]["id"] == local_id
    assert first.delete(valid, headers=owner).status_code == 204
    assert first.get(f"{case}/evidence/{local_id}", headers=owner).json()["incident_ids"] == []


def test_evidence_rejects_raw_or_unsupported_data(clients):  # noqa: F811
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    case = make_case(client, owner)
    grant(client, owner, case)
    endpoint = f"{case}/evidence"
    assert client.get(endpoint).status_code == 401
    for invalid in (
        {"original": "fictional plaintext"}, {"title": "private text"},
        {"byte_size": 20 * 1024 * 1024 + 1}, {"byte_size": 0}, {"mime_type": "text/html"},
        {"mime_type": "image/png"}, {"encryption_iv_b64": "invalid"},
    ):
        response = client.post(endpoint, headers=owner, json={**metadata(), **invalid})
        assert response.status_code == 400, response.text
        assert "fictional plaintext" not in response.text
    response = client.post(endpoint, headers=owner, files={"file": ("message.txt", b"fictional plaintext")})
    assert response.status_code == 400
    assert client.get(endpoint, headers=owner).json()["items"] == []
