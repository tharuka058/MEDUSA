"""Text boundaries, heuristic language routing, and offset-preserving normalization."""

from hashlib import sha256
import re
import unicodedata

from pydantic import BaseModel, ConfigDict, Field, field_validator
from typing import Literal

Language = Literal["auto", "en", "si", "ta", "singlish", "tanglish", "mixed", "unknown"]


class Excerpt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    approved_excerpt: str = Field(min_length=1, max_length=4000)
    input_language: Language = "auto"

    @field_validator("approved_excerpt")
    @classmethod
    def validate_excerpt(cls, value: str) -> str:
        if not value.strip() or any(
            unicodedata.category(char) in {"Cs", "Cc"} and char not in "\r\n\t" for char in value
        ):
            raise ValueError("Provide a text excerpt without control characters")
        return value


IDENTIFIERS = re.compile(
    r"""https?://[^\s<>]+|www\.[^\s<>]+|[\w.+-]+@[\w.-]+\.\w+|(?<!\w)@[\w.]+|"""
    r"""(?<!\w)\d{9}[vVxX]\b|(?<!\w)(?:\d{1,3}\.){3}\d{1,3}(?!\w)|"""
    r"""(?<!\w)\+?\d(?:[ .()-]*\d){5,}(?!\w)""",
    re.IGNORECASE,
)


def minimize(text: str) -> str:
    return IDENTIFIERS.sub("[redacted]", text)


def fingerprint(text: str) -> str:
    return sha256(text.encode()).hexdigest()


def identify(text: str, hint: Language) -> tuple[str, str]:
    if hint not in {"auto", "unknown"}:
        return hint, "user_selected"
    scripts = set()
    for char in text:
        if not char.isalpha():
            continue
        name = unicodedata.name(char, "")
        scripts.add(next((script for script in ("SINHALA", "TAMIL", "LATIN") if script in name), "OTHER"))
    if len(scripts) > 1:
        return "mixed", "script_heuristic"
    if scripts == {"SINHALA"}:
        return "si", "script_heuristic"
    if scripts == {"TAMIL"}:
        return "ta", "script_heuristic"
    normalized, _ = normalize(text)
    if scripts == {"LATIN"}:
        markers = {
            "singlish": r"\b(?:oyata|oyage|mage|karanna|epaa|dennath)\b",
            "tanglish": r"\b(?:unna|unakku|pannuven|anuppu|kolla|unnoda)\b",
            "en": r"\b(?:i|you|your|will|the|hey|please|to|and|me|can)\b",
        }
        present = [name for name, pattern in markers.items() if re.search(pattern, normalized)]
        if len(present) > 1:
            return "mixed", "script_heuristic"
        if present:
            return present[0], "script_heuristic"
    return "unknown", "script_heuristic"


def normalize(text: str) -> tuple[str, list[tuple[int, int]]]:
    parts, offsets = [], []
    index = 0
    while index < len(text):
        end = index + 1
        while end < len(text) and unicodedata.category(text[end]).startswith("M"):
            end += 1
        segment = unicodedata.normalize("NFKC", text[index:end]).casefold()
        for char in segment:
            if unicodedata.category(char) == "Cf":
                continue
            if char.isspace():
                if parts and parts[-1] == " ":
                    offsets[-1] = (offsets[-1][0], end)
                    continue
                char = " "
            parts.append(char)
            offsets.append((index, end))
        index = end
    return "".join(parts), offsets
