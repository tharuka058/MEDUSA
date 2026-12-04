"""Validated Phase 1 API inputs."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

Alias = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Language = Literal["en", "si", "ta"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)
    device_label: str | None = Field(default=None, max_length=120)


class Register(Login):
    password: str = Field(min_length=12, max_length=128)
    display_alias: Alias
    language: Language = "en"

    @field_validator("password")
    @classmethod
    def reject_common_passphrases(cls, value: str) -> str:
        normalized = value.casefold().strip()
        common = {"password1234", "password12345", "123456789012", "qwertyuiop123", "letmein12345"}
        if normalized in common or len(set(normalized)) < 4:
            raise ValueError("Choose a less predictable passphrase")
        return value
