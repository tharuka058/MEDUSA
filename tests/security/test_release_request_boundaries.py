from fastapi.testclient import TestClient

from app.core.request_limits import STRUCTURED_LIMIT
from app.main import app


def test_local_host_guard_and_response_privacy_headers():
    with TestClient(app) as client:
        response = client.get("/api/v1/not-a-route")
        assert response.status_code == 404
        assert response.headers["Cache-Control"] == "no-store"
        assert response.headers["X-Content-Type-Options"] == "nosniff"
        assert response.headers["X-Frame-Options"] == "DENY"
        assert response.headers["Referrer-Policy"] == "no-referrer"
        blocked = client.get("/api/v1/not-a-route", headers={"Host": "fictional.example.org"})
        assert blocked.status_code == 400
        assert blocked.json()["error"]["code"] == "INVALID_HOST"


def test_structured_cap_applies_to_fixed_and_streamed_bodies():
    fake_payload = b"fictional" * (STRUCTURED_LIMIT // 9 + 1)
    with TestClient(app) as client:
        for body in (fake_payload, iter([fake_payload[:100], fake_payload[100:]])):
            response = client.post("/api/v1/auth/login", content=body, headers={"Content-Type": "application/json"})
            assert response.status_code == 413
            assert response.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"
            assert "fictional" not in response.text
