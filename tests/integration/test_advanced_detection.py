"""Fictional inputs and checksum-verified model smoke tests."""

from io import BytesIO
from pathlib import Path

from PIL import Image
import pytest

from medusa_ai.image_screening import MODEL_VERSION
from test_evidence_api import incident, make_case
from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401


def approval(client, headers, case, *, image=False):
    response = client.post(f"{BASE}/consent", headers=headers, json={
        "case_id": case.rsplit("/", 1)[-1], "scope": "ai_image_screening" if image else "ai_text_analysis",
        "purpose": "Fictional test", "provider_disclosed": "medusa_cpu_image" if image else "medusa_pattern_rules",
        "policy_version": "advanced-detection-v1", "granted": True,
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_profile_conversation_review_and_case_graph(clients):
    client, other, identity = clients
    owner = bearer(register(client, identity()))
    foreign = bearer(register(other, identity()))
    case = make_case(client, owner)
    sibling = make_case(client, owner)
    incident_id = incident(client, owner, case)
    sibling_id = incident(client, owner, sibling)
    endpoint = f"{case}/advanced-detection"
    receipt = approval(client, owner, case)
    profile = {"consent_receipt_id": receipt, "approved": True, "username": "fictional-example",
               "reference_username": "fictional-exampl3", "similar_image": True, "profile_url": "https://example.org/unit"}
    response = client.post(f"{endpoint}/profile", headers=owner, json=profile)
    assert response.status_code == 200, response.text
    assert {item["category"] for item in response.json()["findings"]} == {"similar_handle", "similar_image"}
    assert "fictional-example" not in response.text
    assert client.post(f"{sibling}/advanced-detection/profile", headers=owner, json=profile).status_code == 403
    assert other.post(f"{endpoint}/profile", headers=foreign, json=profile).status_code == 404
    conversation = {
        "consent_receipt_id": receipt, "approved": True, "language": "mixed",
        "messages": [{"speaker": "A", "text": "No, stop."},
                     {"speaker": "B", "text": "Private photo anuppu. Yaar kitayum sollathe."}],
    }
    response = client.post(f"{endpoint}/conversation", headers=owner, json=conversation)
    assert response.status_code == 200, response.text
    result = response.json()
    assert {entry["category"]: entry["messages"] for entry in result["findings"]} == {
        "pressure_after_refusal": [1, 2], "private_photo_request": [2], "secrecy_request": [2],
    }
    assert "anuppu" not in response.text
    review = {"incident_id": incident_id, "review_token": result["review_token"], "decisions": [
        {"category": "pressure_after_refusal", "status": "accepted"},
        {"category": "private_photo_request", "status": "edited", "replacement_category": "emotional_pressure"},
        {"category": "secrecy_request", "status": "rejected"},
    ]}
    assert other.post(f"{endpoint}/reviews", headers=foreign, json=review).status_code == 404
    assert client.post(f"{endpoint}/reviews", headers=owner, json={**review, "incident_id": sibling_id}).status_code == 404
    saved = client.post(f"{endpoint}/reviews", headers=owner, json=review)
    assert saved.status_code == 201, saved.text
    assert client.post(f"{endpoint}/reviews", headers=owner, json=review).status_code == 409
    graph = client.get(f"{case}/graph", headers=owner).json()
    assert {row["category"] for row in graph["incidents"][0]["reviewed_findings"]} == {
        "pressure_after_refusal", "emotional_pressure",
    }
    assert graph["relationships"] == []
    assert client.delete(f"{endpoint}/reviews/{saved.json()['id']}", headers=owner).status_code == 204
    assert client.post(f"{BASE}/consent/{receipt}/revoke", headers=owner).status_code == 200
    assert client.post(f"{endpoint}/conversation", headers=owner, json=conversation).status_code == 403


def image_endpoint(client, owner):
    case = make_case(client, owner)
    receipt = approval(client, owner, case, image=True)
    return f"{case}/advanced-detection/image?consent_receipt_id={receipt}", case


def test_image_availability_and_approval_fail_closed(clients, monkeypatch):
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    endpoint, _ = image_endpoint(client, owner)
    monkeypatch.delenv("MEDUSA_IMAGE_MODEL_DIR", raising=False)
    headers = {**owner, "Content-Type": "image/png"}
    assert client.post(endpoint, headers=headers, content=b"fictional").status_code == 400
    assert client.post(f"{endpoint}&approved=yes", headers=headers, content=b"fictional").status_code == 503


def test_actual_model_and_image_validation(clients, monkeypatch):
    cache = Path(".model-cache").resolve()
    if not (cache / "deepfake_hybrid_final.onnx.data").exists():
        pytest.skip("Install checksum-pinned experiment weights to run the actual-model smoke test.")
    monkeypatch.setenv("MEDUSA_IMAGE_MODEL_DIR", str(cache))
    client, _, identity = clients
    owner = bearer(register(client, identity()))
    endpoint, case = image_endpoint(client, owner)
    endpoint += "&approved=yes"
    headers = {**owner, "Content-Type": "image/png"}
    assert client.post(endpoint, headers={**owner, "Content-Type": "image/svg+xml"}, content=b"<svg/>").status_code == 415
    assert client.post(endpoint, headers=headers, content=b"X" * (5 * 1024 * 1024 + 1)).status_code == 413
    assert client.post(endpoint, headers=headers, content=b"invalid").status_code == 400
    fixture = BytesIO()
    with Image.new("RGB", (96, 96), "pink") as image:
        image.save(fixture, "PNG")
    response = client.post(endpoint, headers=headers, content=fixture.getvalue())
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["model_version"] == MODEL_VERSION
    assert result["findings"][0]["category"] in {"model_manipulation_signal", "model_lower_signal", "model_inconclusive"}
    assert client.get(f"{case}/ai-runs", headers=owner).json()["items"] == []
    assert response.headers["Cache-Control"] == "no-store"
