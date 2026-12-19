"""Phase 10.6: the public offline library in English, Sinhala and Tamil."""

import re

from test_phase_one_api import BASE, bearer, clients, register  # noqa: F401

LIBRARY = f"{BASE}/public-library"
SINHALA = re.compile(r"[\u0D80-\u0DFF]")
TAMIL = re.compile(r"[\u0B80-\u0BFF]")


def test_each_language_pack_is_complete_and_marked(clients):
    client, _, _ = clients
    packs = {}
    for language in ("en", "si", "ta"):
        response = client.get(f"{LIBRARY}?language={language}")
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("application/json")
        pack = packs[language] = response.json()
        assert pack["format"] == "medusa-public-library/1" and pack["language"] == language
        assert pack["translation_status"] == ("source" if language == "en" else "pending_native_review")
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", pack["content_updated"])
        assert re.fullmatch(r"[a-f0-9]{16}", pack["version"])
        assert len(pack["lessons"]) == 11 and len(pack["resources"]) == 13
        assert all("answer" not in question and "explanation" not in question
                   for lesson in pack["lessons"] for question in lesson["questions"])
        assert all(row["url"].startswith("https://") and row["language"] == language
                   and row["translation_status"] == pack["translation_status"] for row in pack["resources"])
    # Translations change the text only. Links, sources, kinds and check dates stay identical.
    for language, script in (("si", SINHALA), ("ta", TAMIL)):
        for english, translated in zip(packs["en"]["resources"], packs[language]["resources"], strict=True):
            for key in ("slug", "kind", "url", "source", "last_verified", "status"):
                assert english[key] == translated[key]
            for key in ("explanation", "limitations", "jurisdiction"):
                assert script.search(translated[key]), (language, translated["slug"], key)
                assert translated[key] != english[key]
        assert all(script.search(lesson["title"]) for lesson in packs[language]["lessons"])
    assert len({pack["version"] for pack in packs.values()}) == 3
    # The version is stable, so clients can tell when their saved copy is current.
    assert client.get(f"{LIBRARY}?language=si").json()["version"] == packs["si"]["version"]


def test_directory_follows_the_requested_language(clients):
    client, _, _ = clients
    english = client.get(f"{BASE}/resources").json()["items"]
    tamil = client.get(f"{BASE}/resources?language=ta&kind=support").json()["items"]
    assert english[0]["name"] == "Police emergency service" and english[0]["translation_status"] == "source"
    assert [row["slug"] for row in tamil] == [row["slug"] for row in english if row["kind"] == "support"]
    assert all(TAMIL.search(row["name"]) and row["translation_status"] == "pending_native_review" for row in tamil)
    assert client.get(f"{BASE}/resources?language=fr").status_code == 400
    assert client.get(f"{LIBRARY}?language=fr").status_code == 400


def test_library_is_public_and_identical_for_every_caller(clients):
    first, second, identity = clients
    account = identity()
    owner = bearer(register(first, account))
    anonymous = second.get(f"{LIBRARY}?language=ta")
    signed_in = first.get(f"{LIBRARY}?language=ta", headers=owner)
    assert anonymous.status_code == signed_in.status_code == 200
    assert anonymous.json() == signed_in.json()
    assert "set-cookie" not in signed_in.headers and signed_in.headers["cache-control"] == "no-store"
    assert account["email"] not in signed_in.text and account["display_alias"] not in signed_in.text
