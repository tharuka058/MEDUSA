"""The public offline library: Academy lessons and the legal directory, one language per pack.

Packs hold only public reference text, never account or case data, so browsers may keep them offline.
"""

import json
from functools import cache
from hashlib import sha256

from app.services.academy import LESSONS, VERSION as ACADEMY_VERSION, lesson
from app.services.resource_directory import VERIFIED, directory, translation_status

FORMAT = "medusa-public-library/1"
# The date the library text last changed. Bump it with any lesson, directory or translation edit.
CONTENT_UPDATED = "2026-12-19"
LANGUAGES = ("en", "si", "ta")


@cache
def pack(language: str) -> dict:
    body = {
        "lessons": [lesson(key, language) for key in LESSONS],
        "resources": directory(language),
    }
    # The version follows the text itself, so a client can tell whether its saved copy is current.
    version = sha256(json.dumps(body, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
    return {
        "format": FORMAT,
        "language": language,
        "version": version,
        "academy_version": ACADEMY_VERSION,
        "content_updated": CONTENT_UPDATED,
        "directory_verified": VERIFIED,
        "translation_status": translation_status(language),
        **body,
    }
