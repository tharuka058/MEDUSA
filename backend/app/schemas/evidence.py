"""A metadata-only boundary for the local encrypted vault."""

from base64 import b64decode
from binascii import Error
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, field_validator, model_validator

from app.schemas.phase_one import Input

Modality = Literal["image", "message", "document"]
MAX_EVIDENCE_BYTES = 20 * 1024 * 1024


class EvidenceDigest(Input):
    sha256_hash: str = Field(pattern=r"^[0-9a-fA-F]{64}$")

    @field_validator("sha256_hash")
    @classmethod
    def normalize_digest(cls, value: str) -> str:
        return value.lower()


class EvidenceCreate(EvidenceDigest):
    id: UUID | None = None
    modality: Modality
    mime_type: Literal["image/png", "image/jpeg", "text/plain", "application/pdf"]
    byte_size: int = Field(gt=0, le=MAX_EVIDENCE_BYTES, strict=True)
    encryption_alg: Literal["AES-256-GCM"] = "AES-256-GCM"
    encryption_iv_b64: str = Field(min_length=16, max_length=16)
    local_vault_key_ref: UUID
    captured_at: AwareDatetime | None = None
    exif_stripped: Literal[False] = False

    @field_validator("encryption_iv_b64")
    @classmethod
    def validate_iv(cls, value: str) -> str:
        try:
            if len(b64decode(value, validate=True)) == 12:
                return value
        except Error:
            pass
        raise ValueError("Invalid AES-GCM nonce")

    @model_validator(mode="after")
    def validate_modality(self):
        expected = {"image/png": "image", "image/jpeg": "image", "text/plain": "message", "application/pdf": "document"}
        if expected[self.mime_type] != self.modality:
            raise ValueError("MIME type does not match the modality")
        return self
