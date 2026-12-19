"""Phase 10.6: the offline library is public reference text and never carries account data."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from test_phase_one_api import BASE, bearer, clients, register  # noqa: E402, F401

PRIVATE = "Fictional private marker 7Q2"


def test_private_records_never_enter_a_library_pack(clients):
    first, second, identity = clients
    owner = bearer(register(first, identity()))
    assert first.post(f"{BASE}/cases", headers=owner, json={"title": PRIVATE}).status_code == 201
    assert first.post(f"{BASE}/trusted-contacts", headers=owner,
                      json={"alias": PRIVATE, "contact_channel_ciphertext": ""}).status_code == 201
    for language in ("en", "si", "ta"):
        signed_in = first.get(f"{BASE}/public-library?language={language}", headers=owner)
        assert signed_in.status_code == 200
        assert PRIVATE not in signed_in.text
        assert signed_in.json() == second.get(f"{BASE}/public-library?language={language}").json()


def test_library_is_read_only_and_takes_no_extra_input(clients):
    client, _, _ = clients
    for method in ("post", "patch", "delete"):
        assert getattr(client, method)(f"{BASE}/public-library?language=en").status_code == 405
    # Unknown query values are refused rather than echoed into a cached pack.
    response = client.get(f"{BASE}/public-library?language=<script>")
    assert response.status_code == 400 and "<script>" not in response.text
